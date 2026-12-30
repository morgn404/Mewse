import { config } from "dotenv";
import { PrismaClient } from "@prisma/client";

config({ path: [".env", "../.env"], quiet: true });
const prisma = new PrismaClient();
try {
    if (!process.env.DATABASE_URL)
        throw new Error("Missing DATABASE_URL");
    await prisma.$runCommandRaw({ ping: 1 });
    console.log("Connected to MongoDB.");
    for (const model of ["guild", "playlist", "listeningHistory", "likedTrack"])
        console.log(model, await prisma[model].count());
} catch (error) {
    console.error("Database check failed. Check DATABASE_URL and network access.", error.code ?? "");
    process.exitCode = 1;
} finally {
    await prisma.$disconnect();
}
