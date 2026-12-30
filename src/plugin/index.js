import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginsFolder = path.join(__dirname, "plugins");
function isBotPlugin(input) {
    if (!input || typeof input !== "object")
        return false;
    const candidate = input;
    return typeof candidate.name === "string"
        && typeof candidate.version === "string"
        && typeof candidate.author === "string"
        && typeof candidate.initialize === "function";
}
export default async function loadPlugins(client) {
    if (!fs.existsSync(pluginsFolder))
        return;
    try {
        const pluginFiles = fs.readdirSync(pluginsFolder).filter((file) => file.endsWith(".js"));
        const loadPromises = pluginFiles.map(async (file) => {
            try {
                const pluginPath = path.join(pluginsFolder, file);
                const module = await import(pathToFileURL(pluginPath).href);
                const plugin = module.default;
                if (isBotPlugin(plugin)) {
                    plugin.initialize(client);
                    client.logger.info(`Loaded plugin: ${plugin.name} v${plugin.version}`);
                }
            }
            catch (err) {
                client.logger.error(`Failed to load plugin ${file}:`, err);
            }
        });
        await Promise.all(loadPromises);
    }
    catch (error) {
        client.logger.error("Error accessing plugins directory:", error);
    }
}
