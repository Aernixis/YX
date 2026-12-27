const fs = require('fs');
const path = require('path');
const { EmbedBuilder } = require('discord.js');
const config = require('./config');

const SIZE = config.queue.size;
const STATE_FILE = path.join(__dirname, 'queue-state.json');

// lines[0] is Q1. Each entry is null, { userId } or { ally }.
let lines = Array(SIZE).fill(null);
let listMessageId = null;

try {
  const data = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  lines = Array.from({ length: SIZE }, (_, i) => data.lines?.[i] || null);
  listMessageId = data.listMessageId || null;
} catch (err) {
  if (err.code !== 'ENOENT') console.error(err);
}

function save() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify({ lines, listMessageId }));
  } catch (err) {
    console.error(err);
  }
}

function buildEmbed() {
  const text = lines
    .map((e, i) => `**Q${i + 1}:** ${!e ? '—' : e.userId ? `<@${e.userId}>` : e.ally}`)
    .join('\n');
  return new EmbedBuilder().setTitle('Raid Line').setColor(0xE53935).setDescription(text);
}

async function postList(channel) {
  const old = listMessageId;
  const sent = await channel.send({ embeds: [buildEmbed()] });
  listMessageId = sent.id;
  save();
  if (old) await channel.messages.delete(old).catch(() => null);
}

// Removes a line and moves every line below it up by one.
function removeLine(index) {
  lines.splice(index, 1);
  lines.push(null);
}

function parseNumbers(words) {
  const nums = words.join(' ').split(/[\s,]+/).filter(Boolean);
  const valid = nums.every((n) => /^\d+$/.test(n) && Number(n) >= 1 && Number(n) <= SIZE);
  return nums.length && valid ? [...new Set(nums.map(Number))] : null;
}

function isStaff(member) {
  if (!member) return false;
  return (
    member.permissions.has('Administrator') ||
    config.queue.staffRoleIds.some((id) => member.roles.cache.has(id))
  );
}

async function reply(message, content) {
  await message.reply({ content, allowedMentions: { parse: [] } });
}

async function claim(message, numbers) {
  const taken = [];
  let added = 0;
  for (const n of numbers) {
    if (!lines[n - 1]) {
      lines[n - 1] = { userId: message.author.id };
      added += 1;
    } else if (lines[n - 1].userId !== message.author.id) {
      taken.push(`Q${n}`);
    }
  }
  if (taken.length) await reply(message, `Already taken: ${taken.join(', ')}.`);
  if (added) await postList(message.channel);
}

// Returns true if the message was a line command.
async function handleQueueMessage(message) {
  const words = message.content.trim().split(/\s+/);
  const command = words[0].toLowerCase();
  const args = words.slice(1);

  if ([',remove', ',addally', ',clearlist', ',importlist'].includes(command)) {
    if (!isStaff(message.member)) return true;

    if (command === ',importlist') {
      const source = await message.guild.channels.fetch(config.queue.lineChannelId);
      const recent = await source.messages.fetch({ limit: 50 });
      const list = recent.find((m) => m.embeds.length > 0);
      if (!list) {
        await reply(message, `No embed list was found in <#${source.id}>.`);
        return true;
      }
      const target = await message.guild.channels.fetch(config.queue.announceChannelId);
      await target.send({ embeds: list.embeds });
      await reply(message, `List sent to <#${target.id}>.`);
      return true;
    }

    if (command === ',clearlist') {
      lines = Array(SIZE).fill(null);
      save();
      await reply(message, 'The list was cleared.');
    } else if (command === ',remove') {
      const numbers = parseNumbers(args);
      if (!numbers || numbers.length !== 1) {
        await reply(message, `Use ,remove followed by one line number (1-${SIZE}).`);
        return true;
      }
      removeLine(numbers[0] - 1);
    } else {
      const name = args[0];
      const numbers = parseNumbers(args.slice(1));
      if (!name || name.length > 32 || !numbers) {
        await reply(message, 'Use it like this: ,addally MDUD 1 2 3');
        return true;
      }
      const taken = numbers.filter((n) => lines[n - 1]);
      numbers.filter((n) => !lines[n - 1]).forEach((n) => { lines[n - 1] = { ally: name }; });
      if (taken.length) {
        await reply(message, `Skipped taken lines: ${taken.map((n) => `Q${n}`).join(', ')}.`);
      }
    }

    const channel = await message.guild.channels.fetch(config.queue.lineChannelId);
    await postList(channel);
    return true;
  }

  if (message.channel.id !== config.queue.lineChannelId) return false;

  const single = words.length === 1 && command.match(/^q(\d+)$/);
  if (single || command === 'multiq') {
    const numbers = parseNumbers(single ? [single[1]] : args);
    // Ignore ordinary chat that happens to start the same way
    if (numbers) await claim(message, numbers);
    return Boolean(numbers);
  }

  if (words.length === 1 && (command === 'ingame' || command === 'left')) {
    let removed = false;
    for (let i = SIZE - 1; i >= 0; i -= 1) {
      if (lines[i]?.userId === message.author.id) {
        removeLine(i);
        removed = true;
      }
    }
    if (removed) await postList(message.channel);
    return true;
  }

  return false;
}

module.exports = { handleQueueMessage };
