import { app } from "../../scripts/app.js";
import { api } from "../../scripts/api.js";

export function attachImageMetadata(node) {
    const image = node.widgets?.find(widget => widget.name === "image");
    if (!image) return;
    let timer, request, revision = 0, removed = false, items = [];

    function updateViewers() {
        for (const linkId of node.outputs?.[0]?.links || []) {
            const link = node.graph?.links?.[linkId];
            const target = link && node.graph.getNodeById(link.target_id);
            if ((target?.comfyClass || target?.constructor?.comfyClass || target?.type) !== "BasementUIMetaViewer") continue;
            target.onExecuted?.({ basementui_meta: items.map(item => JSON.stringify(item)) });
        }
    }

    async function read() {
        const current = ++revision;
        request?.abort();
        items = [];
        updateViewers();
        if (!image.value || node.isUploading || removed) return;
        request = new AbortController();
        try {
            const response = await api.fetchApi(`/basementui/image-metadata?image=${encodeURIComponent(image.value)}`, { signal: request.signal });
            const data = await response.json();
            if (removed || current !== revision) return;
            if (!response.ok) throw new Error(data.error || "Could not read image metadata.");
            items = data.items;
            node.onExecuted?.(data.preview);
        } catch (error) {
            if (removed || current !== revision || error.name === "AbortError") return;
            items = [{ name: String(image.value), fields: { prompt: `Unable to read metadata: ${error.message}` } }];
        }
        updateViewers();
        node.setDirtyCanvas?.(true, true);
    }

    function schedule() {
        if (removed) return;
        // Invalidate immediately, even when an older response arrives before the timer.
        revision++;
        request?.abort();
        clearTimeout(timer);
        timer = setTimeout(read, 100);
    }

    const callback = image.callback;
    image.callback = function () {
        const result = callback?.apply(this, arguments);
        schedule();
        return result;
    };
    const changed = node.onWidgetChanged;
    node.onWidgetChanged = function (name) {
        const result = changed?.apply(this, arguments);
        if (name === "image") schedule();
        return result;
    };
    const configured = node.onConfigure;
    node.onConfigure = function () {
        const result = configured?.apply(this, arguments);
        schedule();
        return result;
    };
    const connected = node.onConnectionsChange;
    node.onConnectionsChange = function () {
        const result = connected?.apply(this, arguments);
        schedule();
        return result;
    };
    const remove = node.onRemoved;
    node.onRemoved = function () {
        removed = true;
        revision++;
        clearTimeout(timer);
        request?.abort();
        return remove?.apply(this, arguments);
    };
    schedule();
}

app.registerExtension({
    name: "basementui.imageMetadata",
    nodeCreated(node) {
        if ((node.comfyClass || node.constructor?.comfyClass || node.type) === "BasementImageMetadata") attachImageMetadata(node);
    },
});
