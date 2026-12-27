require('dotenv').config();
const { Client, GatewayIntentBits, Partials, MessageFlags, Options } = require('discord.js');
const config = require('./config');
const { sendTicketPanel, handleTicketInteraction, repairTicketAccess } = require('./ticketSystem');
const { handleLockCommand } = require('./lock');
const { handleRaidLockCommand } = require('./raidlock');
const { handleLinkCommand } = require('./roblox');
const { handleDmCommand } = require('./dm');
const { handleQueueMessage } = require('./queue');
const {
  setupAntinuke,
  setAntinukeEnabled,
  isAntinukeEnabled,
  toggleWhitelist,
  isPermed,
  togglePerm,
} = require('./antinuke');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildModeration,
  ],
  partials: [Partials.Channel],
  makeCache: Options.cacheWithLimits({
    ...Options.DefaultMakeCacheSettings,
    MessageManager: 0,
    ReactionManager: 0,
  }),
});

function extractUserId(text) {
  if (!text) return null;
  const match = text.match(/^<@!?(\d{17,20})>$/) || text.match(/^(\d{17,20})$/);
  return match ? match[1] : null;
}

async function handleNukeCommand(message, args) {
  const isOwner = config.antinuke.ownerIds.includes(message.author.id);
  if (!isOwner && !isPermed(message.author.id)) return;

  const sub = args[0] ? args[0].toLowerCase() : undefined;

  if (sub === 'perm' || sub === 'perms') {
    if (!isOwner) {
      await message.reply('Only owners can perm users.');
      return;
    }

    const userId = extractUserId(args[1]);
    if (!userId) {
      await message.reply('Use ,anuke perm followed by a mention or user ID.');
      return;
    }

    if (config.antinuke.ownerIds.includes(userId)) {
      await message.reply('Owners already have full access.');
      return;
    }

    const added = togglePerm(userId);
    await message.reply({
      content: added
        ? `<@${userId}> was given antinuke permissions.`
        : `<@${userId}> had their antinuke permissions removed.`,
      allowedMentions: { parse: [] },
    });
    return;
  }

  if (sub === 'wl') {
    const userId = extractUserId(args[1]);
    if (!userId) {
      await message.reply('Use ,anuke wl followed by a mention or user ID.');
      return;
    }

    const added = toggleWhitelist(userId);
    await message.reply({
      content: added
        ? `<@${userId}> was added to the antinuke whitelist.`
        : `<@${userId}> was removed from the antinuke whitelist.`,
      allowedMentions: { parse: [] },
    });
    return;
  }

  if (sub === 'on' || sub === 'off') {
    setAntinukeEnabled(sub === 'on');
  } else if (sub) {
    await message.reply('Use ,anuke on, ,anuke off, ,anuke wl <user> or ,anuke perm <user>.');
    return;
  }

  await message.reply(`Antinuke is ${isAntinukeEnabled() ? 'on' : 'off'}.`);
}

client.once('clientReady', async () => {
  console.log(`Logged in as ${client.user.tag}`);
  setupAntinuke(client);

  try {
    const guild = await client.guilds.fetch(config.guildId);
    await repairTicketAccess(guild);
  } catch (err) {
    console.error(err);
  }
});

client.on('interactionCreate', async (interaction) => {
  try {
    await handleTicketInteraction(interaction);
  } catch (err) {
    if (err && (err.code === 10062 || err.code === 40060)) return;
    console.error(err);
    const payload = { content: 'Something went wrong.', flags: MessageFlags.Ephemeral };
    if (interaction.deferred || interaction.replied) {
      await interaction.followUp(payload).catch(() => null);
    } else if (interaction.isRepliable()) {
      await interaction.reply(payload).catch(() => null);
    }
  }
});

client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild) return;

  try {
    if (await handleQueueMessage(message)) return;
  } catch (err) {
    console.error(err);
    await message.reply(`Failed: ${err.message}`).catch(() => null);
    return;
  }

  if (!message.content.startsWith(',')) return;

  const [command, ...args] = message.content.trim().split(/\s+/);
  const lowered = command.toLowerCase();
  if (lowered === ',anuke' || lowered === ',antinuke') {
    try {
      await handleNukeCommand(message, args);
    } catch (err) {
      console.error(err);
    }
    return;
  }

  if (lowered === ',dm') {
    try {
      await handleDmCommand(message, message.content.trim().slice(command.length).trim());
    } catch (err) {
      console.error(err);
      await message.reply(`Failed: ${err.message}`).catch(() => null);
    }
    return;
  }

  if (lowered === ',l' || lowered === ',ul') {
    try {
      await handleLockCommand(message, args, lowered === ',l');
    } catch (err) {
      console.error(err);
    }
    return;
  }

  if (lowered === ',link') {
    try {
      await handleLinkCommand(message, args);
    } catch (err) {
      console.error(err);
      await message.reply(`Failed: ${err.message}`).catch(() => null);
    }
    return;
  }

  if (lowered === ',raidlock' || lowered === ',rl') {
    try {
      await handleRaidLockCommand(message);
    } catch (err) {
      console.error(err);
    }
    return;
  }

  const name = message.content.slice(1).split(' ')[0];
  if (!Object.prototype.hasOwnProperty.call(config.panelAliases || {}, name)) return;
  if (!message.member || !message.member.permissions.has('Administrator')) return;

  try {
    await sendTicketPanel(message.channel, config.panelAliases[name]);
    await message.delete().catch(() => null);
  } catch (err) {
    console.error(err);
    await message.reply(`Failed to send the panel: ${err.message}`).catch(() => null);
  }
});

process.on('unhandledRejection', (err) => console.error(err));

client.login(config.token);
