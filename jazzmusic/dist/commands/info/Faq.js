import { ComponentType, MessageFlags, ContainerBuilder } from "discord.js";
import { Command } from "../../structures/index.js";
import { FAQ_DATA } from "../../constants/FAQ.js";
import { getPaginationButtons, Emojis } from "../../utils/ButtonHelpers.js";
const ITEMS_PER_PAGE = 4;
export default class FAQ extends Command {
    constructor(client) {
        super(client, {
            name: "faq",
            description: "Shows frequently asked questions about the app",
            category: "info",
            cooldown: 3,
            permissions: {
                client: ["SendMessages", "ViewChannel", "EmbedLinks"],
                user: [],
            },
            options: [],
        });
    }
    async run(client, ctx) {
        const totalPages = Math.ceil(FAQ_DATA.length / ITEMS_PER_PAGE);
        let currentPage = 1;
        const generatePagePayload = (page, disableButtons = false) => {
            const startIdx = (page - 1) * ITEMS_PER_PAGE;
            const pageItems = FAQ_DATA.slice(startIdx, startIdx + ITEMS_PER_PAGE);
            const description = pageItems.map(item => {
                let answerText = item.answer;
                item.links.forEach(link => {
                    answerText = answerText.replace(`{${link.text}}`, `[${link.text}](${link.url})`);
                });
                return `**${item.question}**\n\n**Answer:** ${answerText}`;
            }).join("\n\n");
            const tips = [
                "Throughout the app, dates show in the MM/DD/YYYY format.",
                "If the app plays the wrong song, try using the search command."
            ];
            const container = new ContainerBuilder()
                .setAccentColor(client.color.main)
                .addTextDisplayComponents(text => text.setContent(`### ${client.user?.username} FAQ - Page ${page}/${totalPages}`))
                .addSeparatorComponents(sep => sep)
                .addTextDisplayComponents(text => text.setContent(description))
                .addSeparatorComponents(sep => sep)
                .addTextDisplayComponents(text => text.setContent(`-# Tip: ${tips[(page - 1) % tips.length]}`));
            if (totalPages > 1 && !disableButtons) {
                container.addActionRowComponents(() => getPaginationButtons(page, totalPages, "faq", Emojis.PREVIOUS_PAGINATION, Emojis.PAGINATION_NEXT, disableButtons));
            }
            return container;
        };
        const message = await ctx.sendMessage({
            components: [generatePagePayload(currentPage)],
            flags: MessageFlags.IsComponentsV2,
        });
        if (!message || totalPages <= 1)
            return;
        const collector = message.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 120000
        });
        this.listen(collector, "collect", async (interaction) => {
            if (interaction.user.id !== ctx.author.id) {
                await interaction.reply({ content: "This interaction is not for you.", flags: MessageFlags.Ephemeral }).catch(() => { });
                return;
            }
            await interaction.deferUpdate();
            const newPage = parseInt(interaction.customId.split("_")[1] ?? "0", 10);
            if (!isNaN(newPage) && newPage >= 1 && newPage <= totalPages) {
                currentPage = newPage;
                await message.edit({ components: [generatePagePayload(currentPage)] });
            }
        });
        this.listen(collector, "end", async () => {
            if (message.editable) {
                await message.edit({ components: [generatePagePayload(currentPage, true)] });
            }
        });
    }
}
