const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType, MessageFlags } = require('discord.js');
const config = require('./config');

const DELAY_MS = 1500;
const CONFIRM_TIMEOUT_MS = 30000;
// 40003: opening DMs too fast, 20026: bot has been flagged
const STOP_CODES = new Set([40003, 20026]);
let busy = false;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function handleDmCommand(message, text) {
  if (!config.antinuke.ownerIds.includes(message.author.id)) return;

  if (!text) {
    await message.reply('Use ,dm followed by your message.');
    return;
  }
  if (text.length > 2000) {
    await message.reply('That message is over 2000 characters.');
    return;
  }
  if (busy) {
    await message.reply('A DM broadcast is already in progress.');
    return;
  }

  busy = true;
  try {
    const members = [...(await message.guild.members.fetch()).filter((m) => !m.user.bot).values()];

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('dm_send').setLabel('Send').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('dm_cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary)
    );
    const prompt = await message.reply({
      content: `Send your message to ${members.length} members?`,
      components: [row],
    });

    const click = await prompt
      .awaitMessageComponent({
        componentType: ComponentType.Button,
        time: CONFIRM_TIMEOUT_MS,
        filter: (i) => {
          if (i.user.id === message.author.id) return true;
          i.reply({ content: 'This is not your command.', flags: MessageFlags.Ephemeral }).catch(() => null);
          return false;
        },
      })
      .catch(() => null);

    if (!click || click.customId !== 'dm_send') {
      const content = 'Cancelled.';
      if (click) await click.update({ content, components: [] });
      else await prompt.edit({ content, components: [] });
      return;
    }

    await click.update({ content: `Sending to ${members.length} members...`, components: [] });

    let sent = 0;
    let failed = 0;
    let stopped = false;

    for (const member of members) {
      try {
        await member.send({ content: text, allowedMentions: { parse: [] } });
        sent += 1;
      } catch (err) {
        failed += 1;
        if (STOP_CODES.has(err.code)) {
          console.error(err);
          stopped = true;
          break;
        }
      }
      await sleep(DELAY_MS);
    }

    const note = stopped ? ' Stopped early because Discord blocked further DMs.' : '';
    await prompt.edit(`Sent: ${sent}. Failed: ${failed}.${note}`).catch(() => null);
  } finally {
    busy = false;
  }
}

module.exports = { handleDmCommand };
