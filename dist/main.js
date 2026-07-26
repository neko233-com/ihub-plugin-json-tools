"use strict";
const PLUGIN_ID = "ihub-plugin-json-tools";
const FRAME_REQUEST_CHANNEL = "ihub-plugin-bridge/v1";
const FRAME_RESPONSE_CHANNEL = "ihub-host-bridge/v1";
const HOST_TIMEOUT_MS = 8_000;
function requiredElement(id) {
    const element = document.getElementById(id);
    if (!element) {
        throw new Error(`Missing JSON Tools element: #${id}`);
    }
    return element;
}
function isRecord(value) {
    return Boolean(value) && typeof value === "object";
}
const input = requiredElement("json-input");
const output = requiredElement("json-output");
const statusElement = requiredElement("status");
const errorPanel = requiredElement("error-panel");
const errorMessage = requiredElement("error-message");
const inputStats = requiredElement("input-stats");
const outputStats = requiredElement("output-stats");
const indent = requiredElement("indent");
const pendingHostCalls = new Map();
let hostSequence = 0;
window.addEventListener("message", (event) => {
    if (event.source !== window.parent || !isRecord(event.data)) {
        return;
    }
    const message = event.data;
    if (message.channel === FRAME_RESPONSE_CHANNEL && message.type === "event") {
        if (message.name === `ihub://plugin/${PLUGIN_ID}/command`) {
            input.focus();
            setStatus("JSON Tools opened from the command palette. Paste JSON to begin.");
        }
        return;
    }
    if (message.channel !== FRAME_RESPONSE_CHANNEL ||
        message.type !== "response" ||
        typeof message.id !== "string") {
        return;
    }
    const pending = pendingHostCalls.get(message.id);
    if (!pending) {
        return;
    }
    pendingHostCalls.delete(message.id);
    window.clearTimeout(pending.timeout);
    if (message.ok === true) {
        pending.resolve(message.result);
    }
    else {
        pending.reject(new Error(typeof message.error === "string" ? message.error : "iHub host call failed."));
    }
});
function callHost(method, params) {
    if (window.parent === window) {
        return Promise.reject(new Error("No iHub host bridge is available."));
    }
    const id = `json-tools-${Date.now().toString(36)}-${(hostSequence++).toString(36)}`;
    return new Promise((resolve, reject) => {
        const timeout = window.setTimeout(() => {
            pendingHostCalls.delete(id);
            reject(new Error("iHub host call timed out."));
        }, HOST_TIMEOUT_MS);
        pendingHostCalls.set(id, { resolve, reject, timeout });
        window.parent.postMessage({
            channel: FRAME_REQUEST_CHANNEL,
            type: "call",
            id,
            request: {
                pluginId: PLUGIN_ID,
                method,
                params,
            },
        }, "*");
    });
}
function pluralize(count, singular, plural = `${singular}s`) {
    return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}
function updateStats() {
    const inputLines = input.value ? input.value.split(/\r?\n/).length : 0;
    const outputLines = output.value ? output.value.split(/\r?\n/).length : 0;
    inputStats.textContent = `${pluralize(input.value.length, "character")} · ${pluralize(inputLines, "line")}`;
    outputStats.textContent = `${pluralize(output.value.length, "character")} · ${pluralize(outputLines, "line")}`;
}
function setStatus(message, state = "ready") {
    statusElement.textContent = message;
    statusElement.dataset.state = state;
}
function clearError() {
    errorMessage.textContent = "";
    errorPanel.hidden = true;
}
function lineAndColumn(source, offset) {
    const safeOffset = Math.max(0, Math.min(offset, source.length));
    const before = source.slice(0, safeOffset);
    const lines = before.split(/\r?\n/);
    const column = (lines.at(-1)?.length ?? 0) + 1;
    return `line ${lines.length}, column ${column}`;
}
function showParseError(error) {
    const message = error instanceof Error ? error.message : String(error);
    const position = /position (\d+)/i.exec(message)?.[1];
    const location = position ? ` (${lineAndColumn(input.value, Number(position))})` : "";
    errorMessage.textContent = `${message}${location}`;
    errorPanel.hidden = false;
    setStatus("Invalid JSON — nothing was changed.", "error");
}
function parseInput() {
    const source = input.value.trim();
    if (!source) {
        throw new Error("Paste or type JSON before running a tool.");
    }
    return JSON.parse(source);
}
function setOutput(value) {
    output.value = value;
    updateStats();
}
function formatJson() {
    try {
        const spaces = indent.value === "tab" ? "\t" : Number(indent.value);
        setOutput(JSON.stringify(parseInput(), null, spaces));
        clearError();
        setStatus("Formatted locally. No data left this device.", "success");
    }
    catch (error) {
        showParseError(error);
    }
}
function minifyJson() {
    try {
        setOutput(JSON.stringify(parseInput()));
        clearError();
        setStatus("Minified locally. No data left this device.", "success");
    }
    catch (error) {
        showParseError(error);
    }
}
function validateJson() {
    try {
        parseInput();
        clearError();
        setStatus("Valid JSON. No data left this device.", "success");
    }
    catch (error) {
        showParseError(error);
    }
}
async function copyWithSelection(value) {
    const scratch = document.createElement("textarea");
    scratch.value = value;
    scratch.setAttribute("readonly", "");
    scratch.style.position = "fixed";
    scratch.style.opacity = "0";
    document.body.append(scratch);
    scratch.select();
    const copied = document.execCommand("copy");
    scratch.remove();
    if (!copied) {
        throw new Error("The browser did not allow copying.");
    }
}
async function copyResult() {
    const value = output.value || input.value;
    if (!value) {
        setStatus("Nothing to copy yet.", "error");
        return;
    }
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(value);
        }
        else {
            await callHost("clipboard.writeText", { value }).catch(() => copyWithSelection(value));
        }
        setStatus("Copied to the clipboard.", "success");
    }
    catch (error) {
        try {
            await callHost("clipboard.writeText", { value });
            setStatus("Copied through the iHub host.", "success");
        }
        catch {
            try {
                await copyWithSelection(value);
                setStatus("Copied with the browser fallback.", "success");
            }
            catch {
                setStatus(error instanceof Error ? error.message : "Could not copy the text.", "error");
            }
        }
    }
}
function clearAll() {
    input.value = "";
    output.value = "";
    clearError();
    updateStats();
    setStatus("Ready for JSON. Everything stays local.");
    input.focus();
}
function loadExample() {
    input.value = '{"project":"iHub","features":["format","validate","copy"],"offline":true}';
    output.value = "";
    clearError();
    updateStats();
    setStatus("Example loaded. Press Format or ⌘/Ctrl + Enter.");
    input.focus();
}
requiredElement("format").addEventListener("click", formatJson);
requiredElement("minify").addEventListener("click", minifyJson);
requiredElement("validate").addEventListener("click", validateJson);
requiredElement("copy").addEventListener("click", () => void copyResult());
requiredElement("clear").addEventListener("click", clearAll);
requiredElement("example").addEventListener("click", loadExample);
input.addEventListener("input", () => {
    clearError();
    updateStats();
    setStatus("Editing locally. Format when ready.");
});
document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        formatJson();
    }
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        minifyJson();
    }
});
updateStats();
setStatus("Ready for JSON. Everything stays local.");
void callHost("lifecycle.ready", {}).catch(() => {
    // A normal browser preview has no host bridge. The offline UI stays usable.
});
window.addEventListener("pagehide", () => {
    void callHost("lifecycle.dispose", {}).catch(() => undefined);
});
