# markdown-confluence-importer

A CLI tool to import Markdown files into Confluence Cloud pages. It converts Markdown to Confluence storage format (HTML) and upserts pages — creating them if they don't exist, or updating them if they do.

## Features

- Converts Markdown to Confluence-compatible HTML via `marked`
- Auto-detects page title from the first `# Heading` in each file
- **Upsert behavior**: creates a new page or updates an existing one by title
- Wraps bare JSON blocks in fenced code blocks before conversion
- Maps fenced code blocks to the Confluence Code Snippet macro with language support
- Strips unsupported checkbox inputs from task lists
- Processes all `.md` files in `imports/`, or accepts specific files as CLI arguments
- 500 ms delay between requests to avoid rate-limiting

## Requirements

- Node.js 18+
- A Confluence Cloud instance
- A Confluence API token ([generate one here](https://id.atlassian.com/manage-profile/security/api-tokens))

## Setup

1. Install dependencies:

```bash
npm install
```

2. Copy the example env file and fill in your values:

```bash
cp .env.example .env
```

```
CONFLUENCE_BASE_URL=https://<your-instance>.atlassian.net
CONFLUENCE_EMAIL=your-email@example.com
CONFLUENCE_API_TOKEN=your-api-token-here
CONFLUENCE_SPACE_KEY=YOUR_SPACE_KEY
```

3. Place your `.md` files in the `imports/` directory (it will be created on first run if missing).

## Usage

Import all Markdown files in `imports/`:

```bash
node index.js
```

Import specific files (with or without the `.md` extension):

```bash
node index.js my-page.md another-page
```

### Page title resolution

The page title is taken from the first `# H1` heading in the Markdown file. Make sure each file starts with a top-level heading.

## How it works

1. Reads `.md` files from the `imports/` folder (or from CLI arguments).
2. Pre-processes Markdown: wraps bare JSON objects/arrays in fenced code blocks.
3. Converts Markdown to HTML using `marked`.
4. Post-processes HTML:
   - Replaces `<pre><code>` blocks with the Confluence Code Snippet macro. Unsupported languages fall back to `none`.
   - Removes `<input type="checkbox">` elements from task lists.
5. Searches Confluence for an existing page with the same title in the configured space.
   - If found: updates the page to the next version.
   - If not found: creates a new page.

## Supported Code Languages

The Confluence Code Snippet macro supports a specific set of languages. Any language outside this list falls back to `none`:

`actionscript`, `ada`, `applescript`, `bash`, `c`, `c#`, `c++`, `css`, `coffeescript`, `coldfusion`, `delphi`, `diff`, `erlang`, `groovy`, `html`, `java`, `javascript`, `json`, `lua`, `objc`, `perl`, `php`, `powershell`, `python`, `ruby`, `sass`, `scala`, `sql`, `swift`, `typescript`, `vb`, `xml`, `yaml`

## Project Structure

```
markdown-confluence-importer/
├── imports/          # Place your .md files here
├── index.js          # Main script
├── .env              # Your credentials (not committed)
├── .env.example      # Credential template
└── package.json
```
