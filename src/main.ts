const PLUGIN_ID = "ihub-plugin-json-tools";
const FRAME_REQUEST_CHANNEL = "ihub-plugin-bridge/v1";
const FRAME_RESPONSE_CHANNEL = "ihub-host-bridge/v1";
const HOST_TIMEOUT_MS = 8_000;

type JsonRecord = Record<string, unknown>;

interface PendingHostCall {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timeout: number;
}

function requiredElement<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing JSON Tools element: #${id}`);
  }
  return element as T;
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === "object";
}

const input = requiredElement<HTMLTextAreaElement>("json-input");
const output = requiredElement<HTMLTextAreaElement>("json-output");
const statusElement = requiredElement<HTMLElement>("status");
const errorPanel = requiredElement<HTMLElement>("error-panel");
const errorMessage = requiredElement<HTMLElement>("error-message");
const inputStats = requiredElement<HTMLElement>("input-stats");
const outputStats = requiredElement<HTMLElement>("output-stats");
const indent = requiredElement<HTMLSelectElement>("indent");

const pendingHostCalls = new Map<string, PendingHostCall>();
let hostSequence = 0;

window.addEventListener("message", (event: MessageEvent<unknown>) => {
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
  if (
    message.channel !== FRAME_RESPONSE_CHANNEL ||
    message.type !== "response" ||
    typeof message.id !== "string"
  ) {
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
  } else {
    pending.reject(
      new Error(typeof message.error === "string" ? message.error : "iHub host call failed."),
    );
  }
});

function callHost(method: string, params: JsonRecord): Promise<unknown> {
  if (window.parent === window) {
    return Promise.reject(new Error("No iHub host bridge is available."));
  }

  const id = `json-tools-${Date.now().toString(36)}-${(hostSequence++).toString(36)}`;
  return new Promise<unknown>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      pendingHostCalls.delete(id);
      reject(new Error("iHub host call timed out."));
    }, HOST_TIMEOUT_MS);
    pendingHostCalls.set(id, { resolve, reject, timeout });
    window.parent.postMessage(
      {
        channel: FRAME_REQUEST_CHANNEL,
        type: "call",
        id,
        request: {
          pluginId: PLUGIN_ID,
          method,
          params,
        },
      },
      "*",
    );
  });
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}

function updateStats(): void {
  const inputLines = input.value ? input.value.split(/\r?\n/).length : 0;
  const outputLines = output.value ? output.value.split(/\r?\n/).length : 0;
  inputStats.textContent = `${pluralize(input.value.length, "character")} · ${pluralize(inputLines, "line")}`;
  outputStats.textContent = `${pluralize(output.value.length, "character")} · ${pluralize(outputLines, "line")}`;
}

function setStatus(message: string, state: "ready" | "success" | "error" = "ready"): void {
  statusElement.textContent = message;
  statusElement.dataset.state = state;
}

function clearError(): void {
  errorMessage.textContent = "";
  errorPanel.hidden = true;
}

function lineAndColumn(source: string, offset: number): string {
  const safeOffset = Math.max(0, Math.min(offset, source.length));
  const before = source.slice(0, safeOffset);
  const lines = before.split(/\r?\n/);
  const column = (lines.at(-1)?.length ?? 0) + 1;
  return `line ${lines.length}, column ${column}`;
}

function showParseError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  const position = /position (\d+)/i.exec(message)?.[1];
  const location = position ? ` (${lineAndColumn(input.value, Number(position))})` : "";
  errorMessage.textContent = `${message}${location}`;
  errorPanel.hidden = false;
  setStatus("Invalid JSON — nothing was changed.", "error");
}

function parseInput(): unknown {
  const source = input.value.trim();
  if (!source) {
    throw new Error("Paste or type JSON before running a tool.");
  }
  return JSON.parse(source);
}

function setOutput(value: string): void {
  output.value = value;
  updateStats();
}

function formatJson(): void {
  try {
    const spaces = indent.value === "tab" ? "\t" : Number(indent.value);
    setOutput(JSON.stringify(parseInput(), null, spaces));
    clearError();
    setStatus("Formatted locally. No data left this device.", "success");
  } catch (error) {
    showParseError(error);
  }
}

function minifyJson(): void {
  try {
    setOutput(JSON.stringify(parseInput()));
    clearError();
    setStatus("Minified locally. No data left this device.", "success");
  } catch (error) {
    showParseError(error);
  }
}

function validateJson(): void {
  try {
    parseInput();
    clearError();
    setStatus("Valid JSON. No data left this device.", "success");
  } catch (error) {
    showParseError(error);
  }
}

async function copyWithSelection(value: string): Promise<void> {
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

async function copyResult(): Promise<void> {
  const value = output.value || input.value;
  if (!value) {
    setStatus("Nothing to copy yet.", "error");
    return;
  }

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      await callHost("clipboard.writeText", { value }).catch(() => copyWithSelection(value));
    }
    setStatus("Copied to the clipboard.", "success");
  } catch (error) {
    try {
      await callHost("clipboard.writeText", { value });
      setStatus("Copied through the iHub host.", "success");
    } catch {
      try {
        await copyWithSelection(value);
        setStatus("Copied with the browser fallback.", "success");
      } catch {
        setStatus(error instanceof Error ? error.message : "Could not copy the text.", "error");
      }
    }
  }
}

function clearAll(): void {
  input.value = "";
  output.value = "";
  clearError();
  updateStats();
  setStatus("Ready for JSON. Everything stays local.");
  input.focus();
}

function loadExample(): void {
  input.value = '{"project":"iHub","features":["format","validate","copy"],"offline":true}';
  output.value = "";
  clearError();
  updateStats();
  setStatus("Example loaded. Press Format or ⌘/Ctrl + Enter.");
  input.focus();
}

requiredElement<HTMLButtonElement>("format").addEventListener("click", formatJson);
requiredElement<HTMLButtonElement>("minify").addEventListener("click", minifyJson);
requiredElement<HTMLButtonElement>("validate").addEventListener("click", validateJson);
requiredElement<HTMLButtonElement>("copy").addEventListener("click", () => void copyResult());
requiredElement<HTMLButtonElement>("clear").addEventListener("click", clearAll);
requiredElement<HTMLButtonElement>("example").addEventListener("click", loadExample);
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
