const { canUse } = require('./lock');

// Optional: a .ROBLOSECURITY cookie from a throwaway Roblox account.
// Roblox's presence endpoint only returns the server (gameId) to a logged-in
// requester, and only if the target's "who can join me" setting allows it.
const ROBLOX_COOKIE = process.env.ROBLOX_COOKIE;

const DEFAULT_USERNAME = 'poisonsfallen';
const REQUEST_TIMEOUT_MS = 8000;
const COOLDOWN_MS = 5000;
const NAME_CACHE_TTL_MS = 10 * 60 * 1000;

const nameCache = new Map(); // lowercase username -> { user, expires }
const cooldowns = new Map(); // discord user id -> timestamp of last use
let csrfToken = null;

async function getUserByName(username) {
  const key = username.toLowerCase();
  const cached = nameCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.user;

  const res = await fetch('https://users.roblox.com/v1/usernames/users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: false }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Roblox user lookup failed (${res.status})`);

  const data = await res.json();
  const user = data.data && data.data[0] ? data.data[0] : null;
  if (user) nameCache.set(key, { user, expires: Date.now() + NAME_CACHE_TTL_MS });
  return user;
}

async function getPresence(userId) {
  const send = () => {
    const headers = { 'Content-Type': 'application/json' };
    if (ROBLOX_COOKIE) headers.Cookie = `.ROBLOSECURITY=${ROBLOX_COOKIE}`;
    if (csrfToken) headers['x-csrf-token'] = csrfToken;
    return fetch('https://presence.roblox.com/v1/presence/users', {
      method: 'POST',
      headers,
      body: JSON.stringify({ userIds: [userId] }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  };

  let res = await send();
  if (res.status === 403 && res.headers.get('x-csrf-token')) {
    csrfToken = res.headers.get('x-csrf-token'); // Roblox CSRF handshake, reused afterwards
    res = await send();
  }
  if (res.status === 401) {
    throw new Error('Roblox needs a logged-in session for this. Set ROBLOX_COOKIE in your .env.');
  }
  if (res.status === 429) throw new Error('Roblox is rate limiting us. Try again in a few seconds.');
  if (!res.ok) throw new Error(`Roblox presence lookup failed (${res.status})`);

  const data = await res.json();
  return data.userPresences && data.userPresences[0] ? data.userPresences[0] : null;
}

async function handleLinkCommand(message, args) {
  if (!canUse(message)) return;

  // No username given -> use the default. A leading @ is ignored.
  const username = (args[0] || DEFAULT_USERNAME).replace(/^@/, '');
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
    await message.reply('Use ,link or ,link followed by a Roblox username.');
    return;
  }

  const last = cooldowns.get(message.author.id) || 0;
  if (Date.now() - last < COOLDOWN_MS) return;
  cooldowns.set(message.author.id, Date.now());

  const user = await getUserByName(username);
  if (!user) {
    await message.reply(`No Roblox user named **${username}** was found.`);
    return;
  }

  const presence = await getPresence(user.id);
  // userPresenceType: 0 offline, 1 online, 2 in game, 3 in studio
  if (!presence || presence.userPresenceType !== 2) {
    await message.reply(`**${user.name}** is not in a game right now.`);
    return;
  }

  const placeId = presence.placeId || presence.rootPlaceId;
  const jobId = presence.gameId;
  if (!placeId || !jobId) {
    await message.reply(
      `**${user.name}** is in **${presence.lastLocation || 'a game'}**, but Roblox did not return a server. ` +
        'Their join setting may not allow it for this account.'
    );
    return;
  }

  const webLink = `https://www.roblox.com/games/start?placeId=${placeId}&gameInstanceId=${jobId}`;
  const appLink = `roblox://experiences/start?placeId=${placeId}&gameInstanceId=${jobId}`;

  await message.reply({
    content:
      `**${user.name}** is in **${presence.lastLocation || 'a game'}**\n` +
      `Join: <${webLink}>\n` +
      `App link: \`${appLink}\`\n` +
      `Place ID: \`${placeId}\`\nJob ID: \`${jobId}\``,
    allowedMentions: { parse: [] },
  });
}

module.exports = { handleLinkCommand };
