const config = require('./config');

const DELAY_MS = 1500;
// 40003: opening DMs too fast, 20026: bot has been flagged
const STOP_CODES = new Set([40003, 20026]);
let busy = false;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function handleDmCommand(message, text) {
  if (!config.antinuke.ownerIds.includes(message.author.id)) return;

  if (!text) return console.log('[dm] No message given. Use ,dm followed by your message.');
  if (text.length > 2000) return console.log('[dm] Message is over 2000 characters.');
  if (busy) return console.log('[dm] A broadcast is already in progress.');

  busy = true;
  try {
    const members = [...(await message.guild.members.fetch()).filter((m) => !m.user.bot).values()];
    console.log(`[dm] Sending to ${members.length} members...`);

    let sent = 0;
    let failed = 0;

    for (const member of members) {
      try {
        await member.send({ content: text, allowedMentions: { parse: [] } });
        sent += 1;
        console.log(`[dm] Sent to ${member.user.tag}`);
      } catch (err) {
        failed += 1;
        console.log(`[dm] NOT sent to ${member.user.tag}: ${err.message}`);
        if (STOP_CODES.has(err.code)) {
          console.log('[dm] Stopped early because Discord blocked further DMs.');
          break;
        }
      }
      await sleep(DELAY_MS);
    }

    console.log(`[dm] Successfully sent to ${sent} of ${members.length} people. Failed: ${failed}.`);
  } finally {
    busy = false;
  }
}

module.exports = { handleDmCommand };
