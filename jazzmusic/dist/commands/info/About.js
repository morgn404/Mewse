import { ContainerBuilder, MessageFlags } from "discord.js";
import { Command } from "../../structures/index.js";
import { getSocialButtons } from "../../utils/ButtonHelpers.js";
export default class About extends Command {
    constructor(client) {
        super(client, {
            name: "about",
            description: "Learn about the app",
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
        const appName = client.user?.username ?? "Mewse";
        const bodyContent = [
            `### - About ${appName}`,
            `${appName} is a well-designed Discord music app that streams crisp audio from multiple sources. It was created by Arjun in October 2022 with the goal of building something simple and different that people can enjoy and rely on.`,
            `### - Why Choose ${appName}?`,
            "We looked at the top Discord music apps and added our own touch to create something familiar yet unique. The best part is that you can enjoy everything without having to vote or pay.",
            "### - Report & Support",
            "We actively monitor the app for any issues. If you experience any issues, you can submit a [form](https://forms.gle/pjWWdFJu69wAZcD39) or send an email to [arjun@devxcode.in](mailto:arjun@devxcode.in)."
        ].join("\n");
        const container = new ContainerBuilder()
            .setAccentColor(client.color.main)
            .addTextDisplayComponents((text) => text.setContent("### A Project Made with Fondness by Arjun"))
            .addSeparatorComponents((sep) => sep)
            .addTextDisplayComponents((text) => text.setContent(bodyContent))
            .addSeparatorComponents((sep) => sep)
            .addTextDisplayComponents((text) => text.setContent("-# Simple by design, reliable by choice."))
            .addActionRowComponents(getSocialButtons(client.user.id));
        await ctx.sendMessage({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
        });
    }
}
