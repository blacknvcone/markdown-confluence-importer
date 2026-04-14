const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { marked } = require('marked');
require('dotenv').config();

// --- Configuration ---
// Create a .env file (copy from .env.example) and fill in your values.
const CONFIG = {
  baseUrl: process.env.CONFLUENCE_BASE_URL,
  email: process.env.CONFLUENCE_EMAIL,
  apiToken: process.env.CONFLUENCE_API_TOKEN,
  spaceKey: process.env.CONFLUENCE_SPACE_KEY,
};

const REQUIRED_KEYS = ['baseUrl', 'email', 'apiToken', 'spaceKey'];
const missing = REQUIRED_KEYS.filter((k) => !CONFIG[k]);
if (missing.length > 0) {
  const envNames = { baseUrl: 'CONFLUENCE_BASE_URL', email: 'CONFLUENCE_EMAIL', apiToken: 'CONFLUENCE_API_TOKEN', spaceKey: 'CONFLUENCE_SPACE_KEY' };
  console.error('Missing required configuration:');
  missing.forEach((k) => console.error(`  ${envNames[k]} is not set`));
  console.error('\nCreate a .env file based on .env.example or set the env vars before running.');
  process.exit(1);
}

const IMPORTS_DIR = path.join(__dirname, 'imports');
const DELAY_MS = 500;

function getAuthHeader() {
  const credentials = Buffer.from(`${CONFIG.email}:${CONFIG.apiToken}`).toString('base64');
  return `Basic ${credentials}`;
}

function extractTitle(markdown) {
  const match = markdown.match(/^#\s+(.+)/m);
  return match ? match[1].trim() : path.basename(__filename, '.md');
}

function wrapJsonInCodeBlocks(markdown) {
  // Split by existing code fences to avoid double-wrapping
  const parts = markdown.split(/(```[\s\S]*?```)/g);

  return parts
    .map((part, index) => {
      if (index % 2 === 1) return part; // Already a code block, skip

      // Split into paragraphs and check each one for raw JSON
      const paragraphs = part.split(/\n\n+/);
      return paragraphs
        .map((para) => {
          const trimmed = para.trim();
          if (
            (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
            (trimmed.startsWith('[') && trimmed.endsWith(']'))
          ) {
            try {
              JSON.parse(trimmed);
              return `\`\`\`json\n${trimmed}\n\`\`\``;
            } catch {
              return para;
            }
          }
          return para;
        })
        .join('\n\n');
    })
    .join('');
}

// Languages supported by Confluence's built-in code macro.
// Any language outside this set causes a "unsupported extensions" error in the Fabric editor.
const CONFLUENCE_SUPPORTED_LANGUAGES = new Set([
  'actionscript', 'ada', 'applescript', 'bash', 'c', 'c#', 'c++', 'cpp', 'css',
  'coffeescript', 'coldfusion', 'delphi', 'diff', 'erl', 'erlang', 'groovy', 'html',
  'java', 'javafx', 'javascript', 'js', 'json', 'lua', 'none', 'objc', 'perl',
  'php', 'powershell', 'python', 'ruby', 'sass', 'scala', 'sql', 'swift',
  'typescript', 'vb', 'vbnet', 'xml', 'yaml',
]);

function convertCodeBlocksToConfluenceMacro(html) {
  // Convert <pre><code class="language-json">...</code></pre> to Confluence Code Snippet macro.
  // Languages not supported by the Fabric editor (e.g. mermaid) fall back to "none" to avoid
  // a "Content contains unsupported extensions" 400 error.
  return html.replace(
    /<pre><code(?:\s+class="language-(\w+)")?>([\s\S]*?)<\/code><\/pre>/g,
    (_match, lang, code) => {
      const decoded = code
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
      const language = lang && CONFLUENCE_SUPPORTED_LANGUAGES.has(lang.toLowerCase()) ? lang.toLowerCase() : 'none';
      return `<ac:structured-macro ac:name="code" ac:schema-version="1"><ac:parameter ac:name="language">${language}</ac:parameter><ac:plain-text-body><![CDATA[${decoded}]]></ac:plain-text-body></ac:structured-macro>`;
    }
  );
}

function convertTaskListsToPlainList(html) {
  // marked renders "- [ ]" and "- [x]" as <input type="checkbox" disabled>.
  // Confluence storage format does not support <input> elements — they produce
  // unsupported ADF extension nodes and trigger a 400 from the Fabric editor.
  // Strip the checkbox inputs so task items render as plain list items.
  return html.replace(/<input\s+[^>]*type="checkbox"[^>]*>/gi, '');
}

function convertMarkdownToHtml(markdown) {
  const html = marked(wrapJsonInCodeBlocks(markdown));
  return convertCodeBlocksToConfluenceMacro(convertTaskListsToPlainList(html));
}

async function findExistingPage(title) {
  const url = `${CONFIG.baseUrl}/wiki/rest/api/content`;
  const response = await axios.get(url, {
    params: {
      title,
      spaceKey: CONFIG.spaceKey,
      type: 'page',
      expand: 'version',
    },
    headers: {
      Authorization: getAuthHeader(),
      Accept: 'application/json',
    },
  });

  const results = response.data.results;
  return results.length > 0 ? results[0] : null;
}

async function createConfluencePage(title, htmlContent) {
  const url = `${CONFIG.baseUrl}/wiki/rest/api/content`;

  const payload = {
    type: 'page',
    space: { key: CONFIG.spaceKey },
    title: title,
    body: {
      storage: {
        value: htmlContent,
        representation: 'storage',
      },
    },
  };

  const response = await axios.post(url, payload, {
    headers: {
      Authorization: getAuthHeader(),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  });

  return response.data;
}

async function updateConfluencePage(pageId, currentVersion, title, htmlContent) {
  const url = `${CONFIG.baseUrl}/wiki/rest/api/content/${pageId}`;

  const payload = {
    type: 'page',
    title: title,
    version: { number: currentVersion + 1 },
    body: {
      storage: {
        value: htmlContent,
        representation: 'storage',
      },
    },
  };

  const response = await axios.put(url, payload, {
    headers: {
      Authorization: getAuthHeader(),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
  });

  return response.data;
}

async function upsertConfluencePage(title, htmlContent) {
  const existing = await findExistingPage(title);

  if (existing) {
    const updated = await updateConfluencePage(
      existing.id,
      existing.version.number,
      title,
      htmlContent
    );
    return { data: updated, action: 'updated' };
  }

  const created = await createConfluencePage(title, htmlContent);
  return { data: created, action: 'created' };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function importMarkdownFiles() {
  if (!fs.existsSync(IMPORTS_DIR)) {
    fs.mkdirSync(IMPORTS_DIR, { recursive: true });
    console.log(`Created imports directory: ${IMPORTS_DIR}`);
    console.log('Add your .md files to the imports/ folder and run again.');
    return;
  }

  // CLI args: node index.js [file1.md] [file2.md] ...
  const cliArgs = process.argv.slice(2);
  let files;

  if (cliArgs.length > 0) {
    files = cliArgs.map((f) => (f.endsWith('.md') ? f : `${f}.md`));
    const missing = files.filter((f) => !fs.existsSync(path.join(IMPORTS_DIR, f)));
    if (missing.length > 0) {
      console.error(`File(s) not found in imports/: ${missing.join(', ')}`);
      process.exit(1);
    }
  } else {
    files = fs.readdirSync(IMPORTS_DIR).filter((f) => f.endsWith('.md'));
  }

  if (files.length === 0) {
    console.log('No .md files found in imports/ directory.');
    return;
  }

  console.log(`Found ${files.length} markdown file(s) to import.\n`);

  for (const file of files) {
    const filePath = path.join(IMPORTS_DIR, file);
    const markdown = fs.readFileSync(filePath, 'utf-8');
    const title = extractTitle(markdown);
    const html = convertMarkdownToHtml(markdown);

    console.log(`Importing: ${file}`);
    console.log(`  Title: ${title}`);

    try {
      const { data, action } = await upsertConfluencePage(title, html);
      console.log(`  ✓ ${action === 'updated' ? 'Updated' : 'Created'} page: ${CONFIG.baseUrl}/wiki${data._links.webui}\n`);
    } catch (err) {
      if (err.response) {
        console.error(`  ✗ Failed (${err.response.status}): ${JSON.stringify(err.response.data)}\n`);
      } else {
        console.error(`  ✗ Error: ${err.message}\n`);
      }
    }

    if (files.indexOf(file) < files.length - 1) {
      await delay(DELAY_MS);
    }
  }

  console.log('Import complete.');
}

importMarkdownFiles();
