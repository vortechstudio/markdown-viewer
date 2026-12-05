import { open } from "@tauri-apps/plugin-dialog";

import { basicSetup } from "codemirror";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { markdown } from "@codemirror/lang-markdown";
import { oneDark } from "@codemirror/theme-one-dark";
import { openUrl } from "@tauri-apps/plugin-opener";
import { openPath } from "@tauri-apps/plugin-opener";

import { marked } from "marked";
import DOMPurify from "dompurify";

import hljs from "highlight.js";
import "highlight.js/styles/github-dark.css";

const { invoke } = window.__TAURI__.core;

// ------------------------------------------------------------
// Configuration Markdown
// ------------------------------------------------------------

marked.setOptions({
    gfm: true,
    breaks: false,
});

// ------------------------------------------------------------
// État de l'application
// ------------------------------------------------------------

const state = {
    workspace: null,
    files: [],
    tabs: [],
    activePath: null,
    editor: null,
    dirty: new Set(),
    previewRenderId: 0,
    searchTimer: null,
    searchRequestId: 0,
    searchResults: [],
    searchActiveIndex: -1,
    tocObserver: null,
    explorerFilter: "",
    expandedFolders: new Set(),
    theme: "dark",
    settings: {
        editorFontSize: 14,
        previewFontSize: 16,
        lineNumbers: true,
    },
};

// ------------------------------------------------------------
// Éléments DOM
// ------------------------------------------------------------

const elements = {
    fileTree: document.querySelector("#file-tree"),
    fileCount: document.querySelector("#file-count"),
    workspaceName: document.querySelector("#workspace-name"),
    tabs: document.querySelector("#tabs"),
    editorContainer: document.querySelector("#editor-container"),
    editorStatus: document.querySelector("#editor-status"),
    preview: document.querySelector("#preview"),
    saveButton: document.querySelector("#save-btn"),
    statusMessage: document.querySelector("#status-message"),
    documentInfo: document.querySelector("#document-info"),
    searchInput: document.querySelector("#search-input"),
    searchResults: document.querySelector("#search-results"),
    tocList: document.querySelector("#toc-list"),
    explorerFilter: document.querySelector("#explorer-filter"),
    themeToggle: document.querySelector("#theme-toggle"),
    settingsToggle: document.querySelector("#settings-toggle"),
    settingsPanel: document.querySelector("#settings-panel"),
    editorFontSize: document.querySelector("#editor-font-size"),
    editorFontSizeValue: document.querySelector("#editor-font-size-value"),
    previewFontSize: document.querySelector("#preview-font-size"),
    previewFontSizeValue: document.querySelector("#preview-font-size-value"),
    editorLineNumbers: document.querySelector("#editor-line-numbers"),
};

// ------------------------------------------------------------
// Initialisation
// ------------------------------------------------------------

document.addEventListener("DOMContentLoaded", () => {
    initializeTheme();
    bindEvents();
    initializeEditor();
    initializePreferences();
});

function initializeTheme() {
    const savedTheme = localStorage.getItem("markdown-viewer-theme");

    state.theme = savedTheme === "light" ? "light" : "dark";

    applyTheme();
}

function applyTheme() {
    document.documentElement.dataset.theme = state.theme;

    elements.themeToggle.textContent = state.theme === "dark"
        ? "☀️ Thème clair"
        : "🌙 Thème sombre";

    elements.themeToggle.setAttribute(
        "aria-pressed",
        state.theme === "light" ? "true" : "false"
    );
}

function toggleTheme() {
    state.theme = state.theme === "dark" ? "light" : "dark";

    localStorage.setItem("markdown-viewer-theme", state.theme);

    applyTheme();
}

function initializePreferences() {
    try {
        const saved = JSON.parse(
            localStorage.getItem("markdown-viewer-preferences")
        );

        if (saved && typeof saved === "object") {
            state.settings.editorFontSize = Math.min(24, Math.max(10,
                Number(saved.editorFontSize) || 14
            ));

            state.settings.previewFontSize = Math.min(24, Math.max(12,
                Number(saved.previewFontSize) || 16
            ));

            state.settings.lineNumbers = saved.lineNumbers !== false;
        }
    } catch (error) {
        console.warn("Préférences enregistrées invalides :", error);
    }

    elements.editorFontSize.value = state.settings.editorFontSize;
    elements.editorFontSizeValue.textContent =
        `${state.settings.editorFontSize} px`;

    elements.previewFontSize.value = state.settings.previewFontSize;
    elements.previewFontSizeValue.textContent =
        `${state.settings.previewFontSize} px`;

    elements.editorLineNumbers.checked = state.settings.lineNumbers;
}

function savePreferences() {
    localStorage.setItem(
        "markdown-viewer-preferences",
        JSON.stringify(state.settings)
    );
}

function applyPreferences() {
    // Taille de police de l'éditeur
    if (state.editor) {
        state.editor.dom.style.fontSize =
            `${state.settings.editorFontSize}px`;
    }

    // Taille de police de la prévisualisation
    elements.preview.style.fontSize =
        `${state.settings.previewFontSize}px`;

    // Affichage des numéros de ligne
    elements.editorContainer.classList.toggle(
        "line-numbers-hidden",
        !state.settings.lineNumbers
    );

    savePreferences();
}

function bindEvents() {
    document.querySelectorAll(
        "#open-folder-btn, #empty-open-btn, #welcome-open-btn"
    ).forEach(button => {
        button.addEventListener("click", openWorkspace);
    });

    document.querySelector("#refresh-btn")
        .addEventListener("click", loadWorkspaceFiles);

    elements.saveButton.addEventListener("click", saveActiveDocument);

    elements.fileTree.addEventListener("click", handleTreeClick);
    elements.tabs.addEventListener("click", handleTabClick);
    elements.preview.addEventListener("click", handlePreviewClick);
    elements.preview.addEventListener("change", handleTaskCheckboxChange);

    elements.searchInput.addEventListener("input", handleSearchInput);
    elements.searchInput.addEventListener("keydown", handleSearchKeydown);
    elements.searchResults.addEventListener("click", handleSearchResultClick);
    elements.themeToggle.addEventListener("click", toggleTheme);
    elements.settingsToggle.addEventListener("click", () => {
        elements.settingsPanel.hidden = !elements.settingsPanel.hidden;
    });

    document.addEventListener("click", event => {
        if (!event.target.closest(".global-search")) {
            hideSearchResults();
        }
    });

    document.addEventListener("click", event => {
        if (
            !event.target.closest("#settings-panel") &&
            !event.target.closest("#settings-toggle")
        ) {
            elements.settingsPanel.hidden = true;
        }
    });

    elements.tocList.addEventListener("click", handleTocClick);

    elements.explorerFilter.addEventListener("input", event => {
        state.explorerFilter = event.target.value.trim().toLocaleLowerCase("fr");
        renderFileTree();
    });

    elements.editorFontSize.addEventListener("input", event => {
        state.settings.editorFontSize = Number(event.target.value);

        elements.editorFontSizeValue.textContent =
            `${state.settings.editorFontSize} px`;

        applyPreferences();
    });

    elements.previewFontSize.addEventListener("input", event => {
        state.settings.previewFontSize = Number(event.target.value);

        elements.previewFontSizeValue.textContent =
            `${state.settings.previewFontSize} px`;

        applyPreferences();
    });

    elements.editorLineNumbers.addEventListener("change", event => {
        state.settings.lineNumbers = event.target.checked;
        applyPreferences();
    });

    window.addEventListener("keydown", handleGlobalShortcuts);

    window.addEventListener("beforeunload", event => {
        if (state.dirty.size > 0) {
            event.preventDefault();
            event.returnValue = "";
        }
    });
}

// ------------------------------------------------------------
// Éditeur CodeMirror
// ------------------------------------------------------------

function initializeEditor() {
    const theme = EditorView.theme({
        "&": {
            height: "100%",
            fontSize: "14px",
            backgroundColor: "#1e2028",
        },
        ".cm-scroller": {
            overflow: "auto",
            fontFamily: "'Cascadia Code', Consolas, monospace",
        },
        ".cm-gutters": {
            backgroundColor: "#1e2028",
            border: "none",
        },
        ".cm-activeLineGutter": {
            backgroundColor: "#292c36",
        },
        ".cm-activeLine": {
            backgroundColor: "#ffffff08",
        },
    });

    const extensions = [
        basicSetup,
        markdown(),
        oneDark,
        theme,
        EditorView.lineWrapping,
        EditorView.updateListener.of(update => {
            if (update.docChanged) {
                handleEditorChange();
            }
        }),
        keymap.of([
            {
                key: "Mod-s",
                run: () => {
                    saveActiveDocument();
                    return true;
                },
            },
        ]),
    ];

    state.editor = new EditorView({
        state: EditorState.create({
            doc: "",
            extensions,
        }),
        parent: elements.editorContainer,
    });

    applyPreferences();
}

// ------------------------------------------------------------
// Gestion du dossier de travail
// ------------------------------------------------------------

async function openWorkspace() {
    try {
        const selected = await open({
            directory: true,
            multiple: false,
            title: "Sélectionner un dossier de documentation",
        });

        if (!selected) {
            return;
        }

        if (state.dirty.size > 0) {
            const modifiedCount = state.dirty.size;

            const action = await askUnsavedAction(
                `${modifiedCount} document${modifiedCount > 1 ? "s" : ""}`,
                true
            );

            if (action === "cancel") {
                return;
            }

            if (action === "save") {
                const paths = [...state.dirty];

                for (const path of paths) {
                    const saved = await saveDocument(path);

                    if (!saved) {
                        toast(
                            "Changement de dossier annulé : un document n'a pas pu être enregistré.",
                            "error"
                        );

                        return;
                    }
                }
            }
        }

        const workspace = await invoke("set_workspace", {
            path: selected,
        });

        state.workspace = workspace;
        state.tabs = [];
        state.activePath = null;
        state.dirty.clear();
        elements.searchInput.disabled = false;
        elements.searchInput.value = "";
        clearSearchResults();

        elements.explorerFilter.disabled = false;
        elements.explorerFilter.value = "";
        state.explorerFilter = "";
        state.expandedFolders.clear();

        elements.workspaceName.textContent = workspace;
        elements.statusMessage.textContent = "Dossier ouvert";

        await loadWorkspaceFiles();

        renderTabs();
        showEmptyEditor();

        toast("Dossier ouvert avec succès");
    } catch (error) {
        console.error(error);
        toast(error, "error");
    }
}

// ------------------------------------------------------------
// Chargement de l'arborescence
// ------------------------------------------------------------

async function loadWorkspaceFiles() {
    if (!state.workspace) {
        return;
    }

    try {
        state.files = await invoke("list_entries");

        renderFileTree();

        const count = state.files.filter(file => !file.isDir).length;

        elements.fileCount.textContent =
            `${count} document${count > 1 ? "s" : ""}`;

        elements.statusMessage.textContent = "Explorateur actualisé";
    } catch (error) {
        console.error(error);
        toast(error, "error");
    }
}

function buildTree(entries) {
    const root = {
        name: "",
        children: [],
    };

    for (const entry of entries) {
        const parts = entry.path.split("/");
        let current = root;

        parts.forEach((part, index) => {
            let node = current.children.find(child => child.name === part);

            if (!node) {
                node = {
                    name: part,
                    path: parts.slice(0, index + 1).join("/"),
                    isDir: index < parts.length - 1 || entry.isDir,
                    children: [],
                };

                current.children.push(node);
            }

            current = node;
        });
    }

    return root;
}

function renderFileTree() {
    const tree = buildTree(state.files);
    const filter = state.explorerFilter;

    const visibleNodes = filter
        ? filterTreeNodes(tree.children, filter)
        : tree.children;

    elements.fileTree.innerHTML = "";

    const visibleCount = countTreeFiles(visibleNodes);

    if (filter) {
        elements.fileCount.textContent =
            `${visibleCount} résultat${visibleCount > 1 ? "s" : ""}`;
    } else {
        elements.fileCount.textContent =
            `${visibleCount} document${visibleCount > 1 ? "s" : ""}`;
    }

    if (visibleNodes.length === 0) {
        elements.fileTree.innerHTML = `
            <div class="empty-state">
                <p>${filter
                    ? "Aucun document correspondant"
                    : "Aucun document Markdown trouvé"
                }</p>
            </div>
        `;
        return;
    }

    const list = document.createElement("div");
    list.className = "tree-root";

    renderTreeNodes(visibleNodes, list, 0, Boolean(filter));

    elements.fileTree.appendChild(list);
}

function filterTreeNodes(nodes, filter) {
    return nodes
        .map(node => {
            if (!node.isDir) {
                return node.name
                    .toLocaleLowerCase("fr")
                    .includes(filter)
                    ? node
                    : null;
            }

            const children = filterTreeNodes(node.children, filter);

            return children.length > 0
                ? { ...node, children }
                : null;
        })
        .filter(Boolean);
}

function countTreeFiles(nodes) {
    return nodes.reduce((count, node) => {
        return count + (
            node.isDir
                ? countTreeFiles(node.children)
                : 1
        );
    }, 0);
}

function renderTreeNodes(nodes, container, depth, forceExpanded = false) {
    nodes.sort((a, b) => {
        if (a.isDir !== b.isDir) {
            return a.isDir ? -1 : 1;
        }

        return a.name.localeCompare(b.name, "fr", {
            sensitivity: "base",
        });
    });

    for (const node of nodes) {
        const item = document.createElement("div");
        item.className = "tree-item";
        item.dataset.path = node.path;
        item.dataset.type = node.isDir ? "directory" : "file";
        item.style.paddingLeft = `${12 + depth * 16}px`;

        if (node.isDir) {
            item.innerHTML = `
                <span class="tree-chevron">›</span>
                <span class="tree-icon folder-icon">▰</span>
                <span class="tree-name"></span>
            `;

            item.querySelector(".tree-name").textContent = node.name;

            const expanded = forceExpanded || state.expandedFolders.has(node.path);

            const children = document.createElement("div");
            children.className = expanded
                ? "tree-children"
                : "tree-children hidden";

            if (expanded) {
                item.classList.add("expanded");
            }

            renderTreeNodes(node.children, children, depth + 1, forceExpanded);

            container.appendChild(item);
            container.appendChild(children);
        } else {
            item.innerHTML = `
                <span class="tree-chevron empty-chevron"></span>
                <span class="tree-icon file-icon">▤</span>
                <span class="tree-name"></span>
                <span class="dirty-indicator"></span>
            `;

            item.querySelector(".tree-name").textContent = node.name;

            if (state.activePath === node.path) {
                item.classList.add("active");
            }

            if (state.dirty.has(node.path)) {
                item.classList.add("dirty");
            }

            container.appendChild(item);
        }
    }
}

function handleTreeClick(event) {
    const item = event.target.closest(".tree-item");

    if (!item) {
        return;
    }

    if (item.dataset.type === "directory") {
        const children = item.nextElementSibling;
        const expanded = !children.classList.contains("hidden");

        children.classList.toggle("hidden", expanded);
        item.classList.toggle("expanded", !expanded);

        if (expanded) {
            state.expandedFolders.delete(item.dataset.path);
        } else {
            state.expandedFolders.add(item.dataset.path);
        }

        return;
    }

    openDocument(item.dataset.path);
}

function resolveMarkdownLink(href) {
    if (!href || /^(https?:|mailto:|tel:|data:|javascript:)/i.test(href)) {
        return null;
    }

    const hashIndex = href.indexOf("#");

    let rawPath = hashIndex >= 0
        ? href.substring(0, hashIndex)
        : href;

    const rawAnchor = hashIndex >= 0
        ? href.substring(hashIndex + 1)
        : "";

    rawPath = rawPath.split("?")[0];

    let path;
    let anchor;

    try {
        path = decodeURIComponent(rawPath);
        anchor = decodeURIComponent(rawAnchor);
    } catch {
        return null;
    }

    const currentDirectory = state.activePath
        ? state.activePath.split("/").slice(0, -1)
        : [];

    const segments = path.startsWith("/")
        ? []
        : [...currentDirectory];

    if (path.startsWith("/")) {
        path = path.substring(1);
    }

    if (path !== "") {
        segments.push(...path.split("/"));
    }

    const normalized = [];

    for (const segment of segments) {
        if (!segment || segment === ".") {
            continue;
        }

        if (segment === "..") {
            if (normalized.length === 0) {
                return null;
            }

            normalized.pop();
            continue;
        }

        normalized.push(segment);
    }

    const resolvedPath = normalized.join("/");

    // On ne traite ici que les documents Markdown.
    if (!resolvedPath.toLowerCase().endsWith(".md")) {
        return null;
    }

    return {
        path: resolvedPath,
        anchor,
    };
}

async function handlePreviewClick(event) {
    const link = event.target.closest("a");

    if (!link || !elements.preview.contains(link)) {
        return;
    }

    const href = link.getAttribute("href")?.trim();

    if (!href) {
        return;
    }

    // Liens HTTP / HTTPS.
    if (/^https?:\/\//i.test(href)) {
        event.preventDefault();

        try {
            await openUrl(href);
        } catch (error) {
            console.error("Erreur d'ouverture du lien externe :", error);
            toast(error, "error");
        }

        return;
    }

    // Les protocoles externes ne sont pas traités comme des fichiers.
    if (/^(mailto:|tel:|javascript:|data:)/i.test(href)) {
        return;
    }

    // Navigation vers un document Markdown.
    const resolved = resolveMarkdownLink(href);

    if (resolved) {
        event.preventDefault();

        try {
            const opened = await openDocument(resolved.path);

            if (!opened || !resolved.anchor) {
                return;
            }

            const tab = state.tabs.find(
                item => item.path === resolved.path
            );

            if (!tab) {
                return;
            }

            await renderPreview(tab.content);

            const heading = document.getElementById(resolved.anchor);

            if (heading && elements.preview.contains(heading)) {
                heading.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                });
            } else {
                toast(
                    `Titre introuvable : ${resolved.anchor}`,
                    "error"
                );
            }
        } catch (error) {
            console.error(error);
            toast(error, "error");
        }

        return;
    }

    // Les liens sans chemin (ancres seules) restent gérés en interne.
    const rawPath = href.split(/[?#]/, 1)[0];

    if (!rawPath) {
        return;
    }

    // Ressource locale : PDF, DOCX, TXT, etc.
    event.preventDefault();

    let resourcePath;

    try {
        resourcePath = decodeURIComponent(rawPath);
    } catch {
        toast("Chemin de ressource invalide.", "error");
        return;
    }

    try {
        const absolutePath = await invoke("resolve_workspace_file", {
            markdownPath: state.activePath,
            resourcePath,
        });

        await openPath(absolutePath);

    } catch (error) {
        console.error("Erreur d'ouverture de la ressource :", error);
        toast(error, "error");
    }
}

// ------------------------------------------------------------
// Gestion des documents et des onglets
// ------------------------------------------------------------

async function openDocument(path) {
    if (state.activePath === path) {
        return true;
    }

    try {
        let tab = state.tabs.find(item => item.path === path);

        if (!tab) {
            const content = await invoke("read_markdown", { path });

            tab = {
                path,
                name: path.split("/").pop(),
                content,
                savedContent: content,
            };

            state.tabs.push(tab);
        }

        activateTab(path);
        return true;
    } catch (error) {
        console.error(error);
        toast(error, "error");
        return false;
    }
}

function activateTab(path) {
    const tab = state.tabs.find(item => item.path === path);

    if (!tab) {
        return;
    }

    state.activePath = path;

    elements.editorContainer.classList.remove("empty-editor");
    elements.editorContainer.querySelector(".welcome-state")?.remove();

    state.editor.dispatch({
        changes: {
            from: 0,
            to: state.editor.state.doc.length,
            insert: tab.content,
        },
    });

    renderTabs();
    renderPreview(tab.content);
    renderFileTree();
    updateEditorStatus();
}

function renderTabs() {
    elements.tabs.innerHTML = "";

    if (state.tabs.length === 0) {
        elements.tabs.innerHTML = `
            <div class="tabs-placeholder">Aucun document ouvert</div>
        `;
        return;
    }

    for (const tab of state.tabs) {
        const button = document.createElement("button");

        button.className = "tab";
        button.dataset.path = tab.path;

        if (tab.path === state.activePath) {
            button.classList.add("active");
        }

        const dirty = state.dirty.has(tab.path);

        button.innerHTML = `
            <span class="tab-icon">▤</span>
            <span class="tab-name"></span>
            <span class="tab-dirty">${dirty ? "●" : ""}</span>
            <span class="tab-close" title="Fermer">×</span>
        `;

        button.querySelector(".tab-name").textContent = tab.name;

        elements.tabs.appendChild(button);
    }
}

async function handleTabClick(event) {
    const closeButton = event.target.closest(".tab-close");
    const tabElement = event.target.closest(".tab");

    if (!tabElement) {
        return;
    }

    const path = tabElement.dataset.path;

    if (closeButton) {
        await closeTab(path);
        return;
    }

    activateTab(path);
}

async function closeTab(path) {
    const tab = state.tabs.find(item => item.path === path);

    if (!tab) {
        return;
    }

    if (state.dirty.has(path)) {
        const action = await askUnsavedAction(tab.name);

        if (action === "cancel") {
            return;
        }

        if (action === "save") {
            const saved = await saveDocument(path);

            if (!saved) {
                return;
            }
        }
    }

    state.tabs = state.tabs.filter(tab => tab.path !== path);
    state.dirty.delete(path);

    if (state.activePath === path) {
        state.activePath = null;

        const nextTab = state.tabs.at(-1);

        if (nextTab) {
            activateTab(nextTab.path);
        } else {
            showEmptyEditor();
        }
    }

    renderTabs();
    renderFileTree();
}

function askUnsavedAction(documentName, multiple = false) {
    return new Promise(resolve => {
        const dialog = document.createElement("dialog");
        dialog.className = "unsaved-dialog";

        const styles = `
            .unsaved-dialog {
                width: min(420px, calc(100% - 40px));
                padding: 24px;
                border: 1px solid #3b3e49;
                border-radius: 12px;
                background: #252833;
                color: #e5e7eb;
                font-family: inherit;
            }

            .unsaved-dialog::backdrop {
                background: rgba(0, 0, 0, 0.65);
                backdrop-filter: blur(3px);
            }

            .unsaved-dialog h2 {
                margin: 0 0 12px;
                font-size: 18px;
            }

            .unsaved-dialog p {
                margin: 0 0 24px;
                color: #a1a1aa;
                font-size: 14px;
                line-height: 1.5;
                overflow-wrap: anywhere;
            }

            .unsaved-dialog-actions {
                display: flex;
                justify-content: flex-end;
                flex-wrap: wrap;
                gap: 8px;
            }

            .unsaved-dialog button {
                padding: 9px 14px;
                border: 1px solid #414452;
                border-radius: 6px;
                background: #303440;
                color: #e5e7eb;
                cursor: pointer;
            }

            .unsaved-dialog button:hover {
                background: #414655;
            }

            .unsaved-dialog button.primary {
                background: #2563eb;
                border-color: #2563eb;
                color: white;
            }

            .unsaved-dialog button.primary:hover {
                background: #1d4ed8;
            }
        `;

        if (!document.querySelector("#unsaved-dialog-styles")) {
            const style = document.createElement("style");
            style.id = "unsaved-dialog-styles";
            style.textContent = styles;
            document.head.appendChild(style);
        }

        const title = document.createElement("h2");
        title.textContent = multiple
            ? "Modifications non enregistrées"
            : "Modifications non enregistrées";

        const message = document.createElement("p");
        message.textContent = multiple
            ? `${documentName} contient des modifications non enregistrées. Que souhaitez-vous faire ?`
            : `Le document « ${documentName} » contient des modifications non enregistrées. Que souhaitez-vous faire ?`;

        const actions = document.createElement("div");
        actions.className = "unsaved-dialog-actions";

        const cancelButton = document.createElement("button");
        cancelButton.textContent = "Annuler";
        cancelButton.value = "cancel";

        const discardButton = document.createElement("button");
        discardButton.textContent = multiple
            ? "Abandonner tout"
            : "Ne pas enregistrer";
        discardButton.value = "discard";

        const saveButton = document.createElement("button");
        saveButton.textContent = multiple
            ? "Enregistrer tout"
            : "Enregistrer";
        saveButton.value = "save";
        saveButton.className = "primary";

        actions.append(cancelButton, discardButton, saveButton);
        dialog.append(title, message, actions);

        actions.addEventListener("click", event => {
            const button = event.target.closest("button");

            if (button) {
                dialog.close(button.value);
            }
        });

        dialog.addEventListener("cancel", event => {
            event.preventDefault();
            dialog.close("cancel");
        });

        dialog.addEventListener("close", () => {
            const result = dialog.returnValue;
            dialog.remove();
            resolve(result || "cancel");
        });

        document.body.appendChild(dialog);
        dialog.showModal();
    });
}

// ------------------------------------------------------------
// Modification et sauvegarde
// ------------------------------------------------------------

function handleEditorChange() {
    if (!state.activePath) {
        return;
    }

    const tab = state.tabs.find(item => item.path === state.activePath);

    if (!tab) {
        return;
    }

    tab.content = state.editor.state.doc.toString();

    if (tab.content !== tab.savedContent) {
        state.dirty.add(tab.path);
    } else {
        state.dirty.delete(tab.path);
    }

    renderPreview(tab.content);
    renderTabs();
    renderFileTree();
    updateEditorStatus();
}

async function saveActiveDocument() {
    if (!state.activePath) {
        return false;
    }

    return saveDocument(state.activePath);
}

async function saveDocument(path) {
    const tab = state.tabs.find(item => item.path === path);

    if (!tab) {
        return false;
    }

    if (!state.dirty.has(path)) {
        return true;
    }

    const content = tab.content;

    try {
        await invoke("write_markdown", {
            path,
            content,
        });

        tab.savedContent = content;

        if (tab.content === content) {
            state.dirty.delete(path);
        } else {
            state.dirty.add(path);
        }

        renderTabs();
        renderFileTree();

        if (state.activePath === path) {
            updateEditorStatus();
        }

        const stillDirty = state.dirty.has(path);

        elements.statusMessage.textContent = stillDirty
            ? "Document modifié pendant la sauvegarde"
            : "Document enregistré";

        toast(
            stillDirty
                ? "Une nouvelle modification reste à enregistrer"
                : "Document enregistré"
        );

        return !stillDirty;

    } catch (error) {
        console.error(error);
        toast(error, "error");
        return false;
    }
}

function handleGlobalShortcuts(event) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        saveActiveDocument();
    }
}

function updateEditorStatus() {
    const tab = state.tabs.find(item => item.path === state.activePath);

    if (!tab) {
        elements.editorStatus.textContent = "Aucun document";
        elements.saveButton.disabled = true;
        elements.documentInfo.textContent = "";
        return;
    }

    const dirty = state.dirty.has(tab.path);

    elements.editorStatus.textContent = dirty
        ? "Modifications non enregistrées"
        : "Enregistré";

    elements.saveButton.disabled = !dirty;
    elements.documentInfo.textContent = tab.path;
}

// ------------------------------------------------------------
// Prévisualisation Markdown
// ------------------------------------------------------------

function slugifyHeading(text) {
    return text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .trim()
        .replace(/[^\p{L}\p{N}\s-]/gu, "")
        .replace(/\s+/g, "-")
        .replace(/-+/g, "-");
}

async function resolvePreviewImages(container, markdownPath) {
    const images = [...container.querySelectorAll("img")];

    await Promise.all(images.map(async img => {
        const source = img.getAttribute("src")?.trim();

        if (!source) {
            return;
        }

        // Les images distantes et les images data déjà présentes
        // ne nécessitent pas de traitement par le backend.
        if (/^(https?:)?\/\//i.test(source) || /^data:image\//i.test(source)) {
            return;
        }

        // Suppression des paramètres et des ancres éventuelles.
        const imagePath = source.split(/[?#]/, 1)[0];

        let decodedPath;

        try {
            decodedPath = decodeURIComponent(imagePath);
        } catch {
            showImageError(img, source);
            return;
        }

        try {
            const dataUrl = await invoke("read_workspace_image", {
                markdownPath,
                imagePath: decodedPath,
            });

            img.setAttribute("src", dataUrl);

        } catch (error) {
            console.error(`Erreur de chargement de l'image : ${source}`, error);
            showImageError(img, source);
        }
    }));
}

function showImageError(img, source) {
    const error = document.createElement("span");

    error.className = "image-load-error";
    error.textContent = `Image introuvable : ${source}`;

    error.style.display = "inline-block";
    error.style.padding = "8px 12px";
    error.style.margin = "4px";
    error.style.border = "1px dashed #dc6262";
    error.style.borderRadius = "6px";
    error.style.background = "#dc626215";
    error.style.color = "#e88b8b";
    error.style.fontSize = "12px";

    img.replaceWith(error);
}

function handleTaskCheckboxChange(event) {
    const checkbox = event.target.closest(
        'input.task-checkbox[type="checkbox"]'
    );

    if (!checkbox || !state.activePath) {
        return;
    }

    const tab = state.tabs.find(
        item => item.path === state.activePath
    );

    if (!tab) {
        return;
    }

    const taskIndex = Number(checkbox.dataset.taskIndex);

    const taskPattern =
        /^([ \t]*(?:[-+*]|\d+[.)])[ \t]+\[)([ xX])(\])/gm;

    let currentIndex = 0;
    let found = false;

    const updatedContent = tab.content.replace(
        taskPattern,
        (match, prefix, checked, suffix) => {
            if (currentIndex++ !== taskIndex) {
                return match;
            }

            found = true;

            return `${prefix}${checkbox.checked ? "x" : " "}${suffix}`;
        }
    );

    if (!found) {
        toast(
            "Impossible de retrouver la tâche dans le document Markdown.",
            "error"
        );

        return;
    }

    // La modification passe par CodeMirror afin de conserver
    // le mécanisme existant de suivi des modifications.
    state.editor.dispatch({
        changes: {
            from: 0,
            to: state.editor.state.doc.length,
            insert: updatedContent,
        },
    });
}

function transformAdmonitions(container) {
    const types = {
        NOTE: "Note",
        TIP: "Conseil",
        IMPORTANT: "Important",
        WARNING: "Avertissement",
        CAUTION: "Attention",
    };

    container.querySelectorAll("blockquote").forEach(blockquote => {
        const firstParagraph = blockquote.querySelector(":scope > p");

        if (!firstParagraph || !firstParagraph.firstChild) {
            return;
        }

        const firstNode = firstParagraph.firstChild;

        if (firstNode.nodeType !== Node.TEXT_NODE) {
            return;
        }

        const match = firstNode.textContent.match(
            /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/i
        );

        if (!match) {
            return;
        }

        const type = match[1].toUpperCase();

        firstNode.textContent = firstNode.textContent.slice(match[0].length);

        if (!firstNode.textContent.trim()) {
            firstNode.remove();
        }

        if (firstParagraph.firstChild?.nodeName === "BR") {
            firstParagraph.firstChild.remove();
        }

        blockquote.classList.add(
            "admonition",
            `admonition-${type.toLowerCase()}`
        );

        const title = document.createElement("div");
        title.className = "admonition-title";
        title.textContent = types[type];

        blockquote.prepend(title);
    });
}

async function renderPreview(content) {
    const renderId = ++state.previewRenderId;
    const markdownPath = state.activePath;

    try {
        const html = await marked.parse(content);

        // Vérification qu'un rendu plus récent n'a pas été demandé.
        if (
            renderId !== state.previewRenderId ||
            markdownPath !== state.activePath
        ) {
            return;
        }

        // Nettoyage du HTML avant toute manipulation du DOM.
        const template = document.createElement("template");
        template.innerHTML = DOMPurify.sanitize(html);

        // Transformation des blocs d'admonition Markdown.
        transformAdmonitions(template.content);

        // Coloration syntaxique des blocs de code.
        template.content
            .querySelectorAll("pre code")
            .forEach(block => {
                hljs.highlightElement(block);
            });

        // Activation des cases à cocher des listes de tâches Markdown.
        template.content
            .querySelectorAll('li input[type="checkbox"]')
            .forEach((checkbox, index) => {
                checkbox.removeAttribute("disabled");
                checkbox.dataset.taskIndex = index;
                checkbox.classList.add("task-checkbox");
            });

        // Chargement des images locales.
        if (markdownPath) {
            await resolvePreviewImages(template.content, markdownPath);
        }

        // Nouvelle vérification après les appels asynchrones Rust.
        if (
            renderId !== state.previewRenderId ||
            markdownPath !== state.activePath
        ) {
            return;
        }

        elements.preview.replaceChildren(template.content);

        // Génération des identifiants des titres pour les ancres.
        const usedIds = new Map();

        elements.preview
            .querySelectorAll("h1, h2, h3, h4, h5, h6")
            .forEach(heading => {
                const baseId = slugifyHeading(heading.textContent);

                if (!baseId) {
                    return;
                }

                const count = usedIds.get(baseId) || 0;

                usedIds.set(baseId, count + 1);

                heading.id = count === 0
                    ? baseId
                    : `${baseId}-${count}`;

                heading.style.scrollMarginTop = "20px";
            });

        renderTableOfContents();

    } catch (error) {
        console.error("Erreur de rendu Markdown :", error);
    }
}

function renderTableOfContents() {
    // Réinitialisation de l'observateur précédent.
    state.tocObserver?.disconnect();

    elements.tocList.innerHTML = "";

    const headings = [
        ...elements.preview.querySelectorAll(
            "h1, h2, h3, h4, h5, h6"
        )
    ].filter(heading => heading.id && heading.textContent.trim());

    if (headings.length === 0) {
        elements.tocList.innerHTML = `
            <div class="toc-empty">
                Aucun titre détecté
            </div>
        `;
        return;
    }

    headings.forEach(heading => {
        const level = Number(heading.tagName.substring(1));

        const item = document.createElement("button");
        item.type = "button";
        item.className = "toc-item";
        item.dataset.target = heading.id;
        item.dataset.level = level;
        item.textContent = heading.textContent.trim();
        item.title = heading.textContent.trim();

        elements.tocList.appendChild(item);
    });

    // Suivi du titre visible dans la prévisualisation.
    state.tocObserver = new IntersectionObserver(entries => {
        const visibleHeadings = entries
            .filter(entry => entry.isIntersecting)
            .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visibleHeadings.length > 0) {
            setActiveTocItem(visibleHeadings[0].target.id);
        }
    }, {
        root: elements.preview,
        rootMargin: "-10% 0px -80% 0px",
        threshold: 0,
    });

    headings.forEach(heading => {
        state.tocObserver.observe(heading);
    });

    // Active le premier titre par défaut.
    setActiveTocItem(headings[0].id);
}

function handleTocClick(event) {
    const item = event.target.closest(".toc-item");

    if (!item) {
        return;
    }

    const heading = document.getElementById(item.dataset.target);

    if (!heading || !elements.preview.contains(heading)) {
        return;
    }

    heading.scrollIntoView({
        behavior: "smooth",
        block: "start",
    });

    setActiveTocItem(heading.id);
}

function setActiveTocItem(targetId) {
    elements.tocList
        .querySelectorAll(".toc-item")
        .forEach(item => {
            item.classList.toggle(
                "active",
                item.dataset.target === targetId
            );
        });

    elements.tocList
        .querySelector(".toc-item.active")
        ?.scrollIntoView({
            behavior: "smooth",
            block: "nearest",
        });
}


// ------------------------------------------------------------
// Recherche globale Markdown
// ------------------------------------------------------------

function handleSearchInput() {
    clearTimeout(state.searchTimer);

    const query = elements.searchInput.value.trim();

    if (query.length < 2) {
        clearSearchResults();
        return;
    }

    state.searchTimer = setTimeout(() => {
        performSearch(query);
    }, 250);
}

async function performSearch(query) {
    const requestId = ++state.searchRequestId;

    renderSearchMessage("Recherche en cours…");

    try {
        const diskResults = await invoke("search_markdown", { query });

        // Ignore les réponses devenues obsolètes.
        if (
            requestId !== state.searchRequestId ||
            query !== elements.searchInput.value.trim()
        ) {
            return;
        }

        // Les fichiers ouverts seront recherchés depuis leur contenu
        // en mémoire afin de prendre en compte les modifications.
        const openPaths = new Set(
            state.tabs.map(tab => tab.path)
        );

        // Écarte les résultats disque des fichiers ouverts.
        const filteredDiskResults = diskResults.filter(
            result => !openPaths.has(result.path)
        );

        // Recherche dans le contenu actuel des onglets.
        const memoryResults = searchOpenTabs(query);

        // Fusion des résultats.
        const results = [
            ...filteredDiskResults,
            ...memoryResults,
        ].slice(0, 200);

        state.searchResults = results;
        state.searchActiveIndex = -1;

        renderSearchResults(results, query);

    } catch (error) {
        console.error("Erreur de recherche :", error);

        if (requestId === state.searchRequestId) {
            renderSearchMessage("Erreur pendant la recherche.");
        }
    }
}

function searchOpenTabs(query) {
    const normalizedQuery = query.toLowerCase();
    const results = [];

    for (const tab of state.tabs) {
        const lines = tab.content.split(/\r?\n/);

        lines.forEach((line, index) => {
            if (!line.toLowerCase().includes(normalizedQuery)) {
                return;
            }

            results.push({
                name: tab.name,
                path: tab.path,
                lineNumber: index + 1,
                excerpt: createSearchExcerpt(line, query),
            });
        });
    }

    return results;
}

function createSearchExcerpt(line, query) {
    const maxLength = Math.max(240, query.length);

    if (line.length <= maxLength) {
        return line;
    }

    const matchIndex = line.toLowerCase().indexOf(
        query.toLowerCase()
    );

    const start = Math.max(
        0,
        matchIndex - Math.floor((maxLength - query.length) / 2)
    );

    const end = Math.min(
        line.length,
        start + maxLength
    );

    return [
        start > 0 ? "…" : "",
        line.slice(start, end),
        end < line.length ? "…" : "",
    ].join("");
}

function renderSearchResults(results, query) {
    elements.searchResults.innerHTML = "";
    elements.searchResults.hidden = false;
    state.searchActiveIndex = -1;

    // Compteur de résultats
    const header = document.createElement("div");
    header.className = "search-results-header";
    header.textContent = `${results.length} résultat${results.length > 1 ? "s" : ""}`;

    elements.searchResults.appendChild(header);

    if (results.length === 0) {
        const message = document.createElement("div");
        message.className = "search-results-message";
        message.textContent = "Aucun résultat trouvé.";

        elements.searchResults.appendChild(message);
        return;
    }

    results.forEach((result, index) => {
        const item = document.createElement("div");
        item.className = "search-result";
        item.dataset.index = index;
        item.setAttribute("role", "option");

        const heading = document.createElement("div");
        heading.className = "search-result-name";

        const name = document.createElement("span");
        name.textContent = result.name;

        const line = document.createElement("span");
        line.className = "search-result-line";
        line.textContent = `Ligne ${result.lineNumber}`;

        heading.append(name, line);

        const path = document.createElement("div");
        path.className = "search-result-path";
        path.textContent = result.path;

        const excerpt = document.createElement("div");
        excerpt.className = "search-result-excerpt";

        appendHighlightedText(excerpt, result.excerpt, query);

        item.append(heading, path, excerpt);
        elements.searchResults.appendChild(item);
    });
}

function appendHighlightedText(container, text, query) {
    const normalizedText = text.toLowerCase();
    const normalizedQuery = query.toLowerCase();

    if (!normalizedQuery) {
        container.textContent = text;
        return;
    }

    let position = 0;

    while (position < text.length) {
        const matchIndex = normalizedText.indexOf(
            normalizedQuery,
            position
        );

        if (matchIndex === -1) {
            container.appendChild(
                document.createTextNode(text.slice(position))
            );
            break;
        }

        // Texte avant l'occurrence
        if (matchIndex > position) {
            container.appendChild(
                document.createTextNode(
                    text.slice(position, matchIndex)
                )
            );
        }

        // Occurrence surlignée
        const mark = document.createElement("mark");
        mark.textContent = text.slice(
            matchIndex,
            matchIndex + query.length
        );

        container.appendChild(mark);

        position = matchIndex + query.length;
    }
}

function renderSearchMessage(message) {
    elements.searchResults.innerHTML = "";

    const item = document.createElement("div");
    item.className = "search-results-message";
    item.textContent = message;

    elements.searchResults.appendChild(item);
    elements.searchResults.hidden = false;
}

function handleSearchKeydown(event) {
    if (elements.searchResults.hidden) {
        return;
    }

    const items = elements.searchResults.querySelectorAll(".search-result");

    if (event.key === "ArrowDown") {
        event.preventDefault();

        if (items.length === 0) return;

        state.searchActiveIndex = Math.min(
            state.searchActiveIndex + 1,
            items.length - 1
        );

        updateSearchActiveResult(items);
    }

    if (event.key === "ArrowUp") {
        event.preventDefault();

        if (items.length === 0) return;

        state.searchActiveIndex = Math.max(
            state.searchActiveIndex - 1,
            0
        );

        updateSearchActiveResult(items);
    }

    if (event.key === "Enter") {
        event.preventDefault();

        const index = state.searchActiveIndex >= 0
            ? state.searchActiveIndex
            : 0;

        const result = state.searchResults[index];

        if (result) {
            openSearchResult(result);
        }
    }

    if (event.key === "Escape") {
        hideSearchResults();
    }
}

function updateSearchActiveResult(items) {
    items.forEach((item, index) => {
        item.classList.toggle(
            "active",
            index === state.searchActiveIndex
        );
    });

    items[state.searchActiveIndex]?.scrollIntoView({
        block: "nearest",
    });
}

function handleSearchResultClick(event) {
    const item = event.target.closest(".search-result");

    if (!item) return;

    const result = state.searchResults[Number(item.dataset.index)];

    if (result) {
        openSearchResult(result);
    }
}

async function openSearchResult(result) {
    try {
        const opened = await openDocument(result.path);

        if (!opened) return;

        const lineNumber = Math.max(1, result.lineNumber);
        const line = state.editor.state.doc.line(
            Math.min(lineNumber, state.editor.state.doc.lines)
        );

        state.editor.dispatch({
            selection: {
                anchor: line.from,
            },
            effects: EditorView.scrollIntoView(line.from, {
                y: "center",
            }),
        });

        state.editor.focus();

        elements.searchInput.value = "";
        hideSearchResults();

        elements.statusMessage.textContent =
            `Positionné à la ligne ${lineNumber}`;

    } catch (error) {
        console.error(error);
        toast(error, "error");
    }
}

function hideSearchResults() {
    elements.searchResults.hidden = true;
    state.searchActiveIndex = -1;
}

function clearSearchResults() {
    clearTimeout(state.searchTimer);

    // Invalide les recherches encore en cours.
    state.searchRequestId++;

    state.searchResults = [];
    state.searchActiveIndex = -1;

    elements.searchResults.innerHTML = "";
    elements.searchResults.hidden = true;
}


// ------------------------------------------------------------
// États vides et notifications
// ------------------------------------------------------------

function showEmptyEditor() {
    state.activePath = null;

    state.editor.dispatch({
        changes: {
            from: 0,
            to: state.editor.state.doc.length,
            insert: "",
        },
    });

    elements.preview.innerHTML = `
        <div class="preview-empty">
            La prévisualisation apparaîtra ici.
        </div>
    `;

    elements.editorContainer.classList.add("empty-editor");

    elements.editorStatus.textContent = "Aucun document";
    elements.saveButton.disabled = true;
    elements.documentInfo.textContent = "";

    elements.editorContainer.querySelector(".welcome-state")?.remove();

    const welcome = document.createElement("div");
    welcome.className = "welcome-state";
    welcome.innerHTML = `
        <div class="welcome-logo">M</div>
        <h1>Markdown Viewer</h1>
        <p>Sélectionnez un document dans l'explorateur pour commencer.</p>
    `;

    elements.editorContainer.appendChild(welcome);
}

function toast(message, type = "success") {
    const notification = document.createElement("div");

    notification.className = `toast toast-${type}`;
    notification.textContent = String(message);

    document.querySelector("#toast-container").appendChild(notification);

    setTimeout(() => notification.remove(), 3500);
}