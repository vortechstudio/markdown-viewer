# Markdown Viewer

A desktop Markdown editor and documentation viewer built with **Tauri 2**, **Rust**, and **Vanilla JavaScript**.

Markdown Viewer provides a workspace-based environment to browse, edit, and preview Markdown documentation, with integrated navigation and search.

## Features

### Workspace and file management
- Open a local documentation workspace.
- Browse files and folders through the integrated explorer.
- Filter documents in the file explorer.
- Expand and collapse folders.
- Remember folder expansion state.
- Open multiple Markdown documents using tabs.
- Preserve unsaved changes when switching between tabs.
- Save documents using the interface or `Ctrl + S`.
- Warn before closing documents containing unsaved changes.

### Markdown editor
- CodeMirror 6 editor.
- Syntax highlighting.
- Configurable editor font size.
- Optional line numbers.
- Live Markdown preview.
- Configurable preview font size.

### Documentation navigation
- Integrated table of contents generated from Markdown headings.
- Navigate between headings in the preview.
- Support for relative Markdown links and anchor links.
- Support for local images.
- Open external HTTP/HTTPS links in the default browser.
- Open local resources from the workspace.

### Search
- Search across Markdown documents in the workspace.
- Display matching excerpts and line numbers.
- Navigate directly to matching content.
- Keyboard navigation through search results.

### Markdown rendering
- GitHub-style code block syntax highlighting.
- Enhanced table rendering.
- Interactive task list checkboxes.
- Admonitions:
  - NOTE
  - TIP
  - IMPORTANT
  - WARNING
  - CAUTION

### Appearance and preferences
- Dark and light themes.
- Persistent theme preference.
- Persistent editor and preview settings.

## Technology Stack

| Component | Technology |
|---|---|
| Desktop framework | Tauri 2 |
| Backend | Rust |
| Frontend | Vanilla JavaScript |
| Editor | CodeMirror 6 |
| Markdown parser | marked |
| HTML sanitization | DOMPurify |
| Syntax highlighting | highlight.js |
| Build tool | Vite |

## Requirements

To build the application locally, you need:

- Node.js and npm.
- Rust toolchain.
- Tauri 2 development prerequisites for your operating system.

For Windows development, refer to the official [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

## Installation

Clone the repository:

```bash
git clone https://github.com/VortechStudio/markdown-viewer.git
cd markdown-viewer
```

Install frontend dependencies:

```bash
npm install
```

## Development

Start the desktop application in development mode:

```bash
npm run tauri dev
```

Start only the Vite development server:

```bash
npm run dev
```

## Production Build

Build the frontend:

```bash
npm run build
```

Build the desktop application:

```bash
npm run tauri build
```

The generated application bundles are available under:

```text
src-tauri/target/release/bundle/
```

## Project Structure

```text
markdown-viewer/
â”œâ”€â”€ src/                  # Frontend application
â”œâ”€â”€ src-tauri/
â”‚   â”œâ”€â”€ src/              # Rust backend
â”‚   â”œâ”€â”€ capabilities/     # Tauri permissions
â”‚   â”œâ”€â”€ icons/            # Application icons
â”‚   â”œâ”€â”€ Cargo.toml
â”‚   â””â”€â”€ tauri.conf.json
â”œâ”€â”€ package.json
â”œâ”€â”€ package-lock.json
â”œâ”€â”€ vite.config.js
â””â”€â”€ README.md
```

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.
