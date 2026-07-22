const { Client, Intents } = require('discord.js-selfbot-v13');

const USER_TOKEN = process.env.USER_TOKEN || process.argv[2] || 'MTUyODQ3MjQxNDQwNzg4ODk5Nw.GJvKpM.onhmj0vyI2vLfr9nzADlE5kGC0JdaSwVaTMwmw';

if (!USER_TOKEN) {
  console.error('ERROR: set USER_TOKEN in the script or pass it as an argument');
  process.exit(1);
}

const client = new Client({
  intents: [
    Intents.FLAGS.GUILDS,
    Intents.FLAGS.GUILD_MESSAGES,
    Intents.FLAGS.DIRECT_MESSAGES,
    Intents.FLAGS.GUILD_MEMBERS,
    Intents.FLAGS.MESSAGE_CONTENT,
  ],
  partials: ['CHANNEL', 'MESSAGE'],
});

const lockedGroups = new Set();
const groupSnapshots = new Map();
const TOKEN = USER_TOKEN;
const AUTO_ADD_USER_ID = '1528472414407888997';
const fetch = require('node-fetch');
const fs = require('fs');
const path = require('path');
let stopRequested = false;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function acceptFriendRequest(userId) {
  if (!userId) return false;
  const url = `https://discord.com/api/v9/users/@me/relationships/${userId}`;
  try {
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: TOKEN,
        'User-Agent': 'DiscordBot (https://github.com, 1.0)'
      }
    });
    return res.ok;
  } catch (e) {
    return false;
  }
}

async function removeFriend(userId) {
  if (!userId) return false;
  const url = `https://discord.com/api/v9/users/@me/relationships/${userId}`;
  try {
    const res = await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: TOKEN,
        'User-Agent': 'DiscordBot (https://github.com, 1.0)'
      }
    });
    return res.ok;
  } catch (e) {
    return false;
  }
}

async function acceptPendingFriendRequests() {
  try {
    const res = await fetch('https://discord.com/api/v9/users/@me/relationships', {
      headers: {
        Authorization: TOKEN,
        'User-Agent': 'DiscordBot (https://github.com, 1.0)'
      }
    });

    if (!res.ok) return;
    const relationships = await res.json().catch(() => []);
    if (!Array.isArray(relationships)) return;

    for (const relation of relationships) {
      const type = relation?.type;
      const userId = relation?.id || relation?.user?.id;
      if (!userId) continue;
      const isPendingIncoming = type === 3 || type === '3' || type === 'PENDING_INCOMING';
      if (!isPendingIncoming) continue;

      console.log(`Pending incoming friend request detected for ${userId} (type=${type})`);
      const accepted = await acceptFriendRequest(userId);
      if (accepted) {
        console.log(`Accepted friend request from ${userId}`);
        const group = await createPrivateGroupWithUser(userId);
        if (group?.id) {
          console.log(`Created private group ${group.id} with ${userId}`);
          const removed = await removeFriend(userId);
          if (removed) {
            console.log(`Removed ${userId} from friends after creating group ${group.id}`);
          }
        }
      } else {
        console.log(`Failed to accept friend request from ${userId}`);
      }
    }
  } catch (e) {
    console.error('acceptPendingFriendRequests error:', e?.message || e);
  }
}

async function createPrivateGroupWithUser(userId) {
  if (!userId) return null;
  try {
    const res = await fetch('https://discord.com/api/v9/users/@me/channels', {
      method: 'POST',
      headers: {
        Authorization: TOKEN,
        'Content-Type': 'application/json',
        'User-Agent': 'DiscordBot (https://github.com, 1.0)'
      },
      body: JSON.stringify({ recipients: [userId] })
    });

    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    return data;
  } catch (e) {
    return null;
  }
}

async function deleteMessageById(channel, messageId) {
  try {
    const res = await fetch(`https://discord.com/api/v9/channels/${channel.id}/messages/${messageId}`, {
      method: 'DELETE',
      headers: {
        Authorization: TOKEN,
        'User-Agent': 'DiscordBot (https://github.com, 1.0)'
      }
    });
    return res.ok;
  } catch (e) {
    return false;
  }
}

async function fetchRecentMessages(channel, beforeId) {
  try {
    if (!channel || !channel.id) return [];
    
    const opts = { limit: 100 };
    if (beforeId) opts.before = beforeId;
    
    try {
      const fetched = await channel.messages.fetch(opts, { cache: false, force: true });
      if (fetched && typeof fetched.values === 'function') {
        return Array.from(fetched.values());
      }
      if (fetched && typeof fetched.toJSON === 'function') {
        return fetched.toJSON();
      }
      return Array.isArray(fetched) ? fetched : [];
    } catch (e) {
      console.log(`Discord.js fetch failed for ${channel.id}, trying REST API`);
    }

    const url = `https://discord.com/api/v9/channels/${channel.id}/messages?limit=100${beforeId ? `&before=${beforeId}` : ''}`;
    const res = await fetch(url, {
      headers: {
        Authorization: TOKEN,
        'User-Agent': 'DiscordBot (https://github.com, 1.0)'
      }
    });
    if (!res.ok) {
      console.error(`REST API returned ${res.status} for channel ${channel.id}`);
      return [];
    }
    const data = await res.json().catch(() => []);
    return Array.isArray(data) ? data : [];
  } catch (e) {
    console.error('fetchRecentMessages error:', e?.message || e);
    return [];
  }
}

async function clearAuthorMessages(channel, authorId) {
  let totalDeleted = 0;
  let beforeId = undefined;

  while (true) {
    const messages = await fetchRecentMessages(channel, beforeId);
    if (!messages.length) break;

    for (const message of messages) {
      if (stopRequested) break;

      const msgAuthorId = message?.author?.id || message?.authorId || message?.user?.id;
      if (msgAuthorId !== authorId) continue;

      const messageId = message?.id;
      if (!messageId) continue;

      let deleted = false;
      if (message.delete && typeof message.delete === 'function') {
        try {
          await message.delete().catch(() => null);
          deleted = true;
        } catch (e) {}
      } else {
        deleted = await deleteMessageById(channel, messageId);
      }

      if (deleted) {
        totalDeleted++;
        await sleep(250);
      }
    }

    if (stopRequested) break;

    const last = messages[messages.length - 1];
    if (!last?.id) break;
    beforeId = last.id;
    await sleep(200);
  }

  return totalDeleted;
}

client.on('ready', () => {
  console.log(`Connected as ${client.user.tag}`);
});

client.on('relationshipAdd', async (relationship) => {
  try {
    const type = relationship?.type;
    const userId = relationship?.id || relationship?.user?.id;
    const isPendingIncoming = type === 3 || type === '3' || type === 'PENDING_INCOMING';
    if (!isPendingIncoming || !userId) return;

    const accepted = await acceptFriendRequest(userId);
    if (accepted) {
      console.log(`Auto-accepted friend request from ${userId}`);
      const group = await createPrivateGroupWithUser(userId);
      if (group?.id) {
        console.log(`Created private group ${group.id} with ${userId}`);
        const removed = await removeFriend(userId);
        if (removed) {
          console.log(`Removed ${userId} from friends after creating group ${group.id}`);
        }
      }
    }
  } catch (e) {
    console.error('relationshipAdd handler error:', e?.message || e);
  }
});

setInterval(() => {
  acceptPendingFriendRequests().catch(() => null);
}, 10000);

// Poll locked groups periodically to detect recipient changes (fallback when channelUpdate doesn't fire)
async function pollLockedGroups() {
  const channelIds = Array.from(lockedGroups);
  await Promise.allSettled(channelIds.map(async (channelId) => {
    try {
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel) return;
      const prev = groupSnapshots.get(channelId) || new Set();
      const current = new Set();
      try { channel.recipients?.forEach((u) => current.add(u.id)); } catch (e) {}

      const newIds = Array.from(current).filter((id) => !prev.has(id));
      if (newIds.length > 0) {
        const results = await Promise.allSettled(newIds.map((id) => removeRecipientREST(channelId, id)));
        results.forEach((res, i) => {
          const id = newIds[i];
          if (res.status === 'fulfilled' && res.value) console.log(`Polled: removed ${id} from locked group ${channelId}`);
          else console.log(`Polled: failed to remove ${id} from ${channelId}`);
        });
      }
    } catch (e) {
      console.error('pollLockedGroups error:', e?.message || e);
    }
  }));
}

// start polling every 1 second for faster removals
setInterval(pollLockedGroups, 1000);

async function sendLoveMessages(channel) {
  const text = "je t'aime ilyes";
  let sent = 0;

  for (; sent < 15; sent++) {
    if (stopRequested) break;
    await channel.send(text).catch(() => null);
    await sleep(250);
  }

  stopRequested = false;
  return sent;
}

async function sendHelpMessage(channel) {
  const helpText = `📋 Commandes disponibles :

• ilyes clear : efface ses propres messages dans le salon actuel
• ilyes love : envoie 15 fois "je t'aime ilyes"
• ilyes stop : interrompt immédiatement le love ou le clear en cours
• ilyes help : affiche ce message d’aide`;
  try { await channel.send(helpText).catch(() => null); } catch (e) {}
}

client.on('messageCreate', async (message) => {
  try {
    if (!message?.author) return;
    if (message.author.id !== client.user.id) return;

    const rawContent = String(message.content || '').trim();
    if (!rawContent) return;

    const normalized = rawContent.toLowerCase().replace(/\s+/g, ' ').trim();
    const command = normalized.replace(/^(!|\/)+/, '').trim();
    const lockCommands = new Set(['ilyes lock']);
    const unlockCommands = new Set(['ilyes unlock']);
    const helpCommands = new Set(['ilyes help']);
    const clearCommands = new Set(['ilyes clear']);
    const loveCommands = new Set(['ilyes love']);
    const stopCommands = new Set(['ilyes stop']);

    if (!command.startsWith('ilyes ')) {
      return;
    }

    if (!lockCommands.has(command) && !unlockCommands.has(command) && !helpCommands.has(command)
      && !clearCommands.has(command) && !loveCommands.has(command)
      && !stopCommands.has(command)) {
      return;
    }

    const channel = message.channel;
    const isGroupDM = channel?.type === 'GROUP_DM' || channel?.type === 3;

    if ((lockCommands.has(command) || unlockCommands.has(command)) && !isGroupDM) {
      try { await message.reply('Commande disponible uniquement dans un groupe (Group DM).').catch(() => null); } catch (e) {}
      return;
    }

    try { await message.delete().catch(() => null); } catch (e) {}

    if (helpCommands.has(command)) {
      await sendHelpMessage(channel);
      return;
    }

    if (clearCommands.has(command)) {
      stopRequested = false;
      await clearAuthorMessages(channel, client.user.id);
      return;
    }

    if (loveCommands.has(command)) {
      stopRequested = false;
      await sendLoveMessages(channel);
      return;
    }

    if (stopCommands.has(command)) {
      stopRequested = true;
      try { await channel.send('Arrêt des actions en cours.').catch(() => null); } catch (e) {}
      return;
    }

    if (lockCommands.has(command)) {
      lockedGroups.add(channel.id);
      const ids = new Set();
      try { channel.recipients?.forEach((u) => ids.add(u.id)); } catch (e) {}
      groupSnapshots.set(channel.id, ids);
      console.log(`Group ${channel.id} locked`);
      try { await message.reply('Groupe verrouillé — nouveaux ajouts seront retirés automatiquement.').catch(() => null); } catch (e) {}
      return;
    }

    if (unlockCommands.has(command)) {
      lockedGroups.delete(channel.id);
      groupSnapshots.delete(channel.id);
      console.log(`Group ${channel.id} unlocked`);
      try { await message.reply('Groupe déverrouillé.').catch(() => null); } catch (e) {}
      return;
    }
  } catch (err) {
    console.error('Error handling command:', err?.message || err);
  }
});



// Helper to remove a recipient from a group DM via REST
async function removeRecipientREST(channelId, userId) {
  const url = `https://discord.com/api/v9/channels/${channelId}/recipients/${userId}`;
  try {
    const res = await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: TOKEN,
        'User-Agent': 'DiscordBot (https://github.com, 1.0)'
      }
    });
    return res.ok;
  } catch (e) {
    return false;
  }
}

async function addRecipientToGroup(channel, userId) {
  if (!channel || !userId || channel.type !== 'GROUP_DM') return false;

  const recipients = new Set();
  try {
    channel.recipients?.forEach((u) => recipients.add(u.id));
  } catch (e) {}

  if (recipients.has(userId)) return true;

  const methods = ['addRecipient', 'addMember'];
  for (const method of methods) {
    const fn = channel?.[method];
    if (typeof fn === 'function') {
      try {
        await fn.call(channel, userId);
        return true;
      } catch (e) {}
    }
  }

  const url = `https://discord.com/api/v9/channels/${channel.id}/recipients/${userId}`;
  try {
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: TOKEN,
        'Content-Type': 'application/json',
        'User-Agent': 'DiscordBot (https://github.com, 1.0)'
      },
      body: JSON.stringify({})
    });
    return res.ok;
  } catch (e) {
    return false;
  }
}

async function ensureAutoAddedRecipient(channel) {
  if (!channel || channel.type !== 'GROUP_DM') return false;
  const userId = AUTO_ADD_USER_ID;
  if (!userId) return false;

  const added = await addRecipientToGroup(channel, userId);
  if (added) {
    console.log(`Auto-added ${userId} to group ${channel.id}`);
  }
  return added;
}

client.on('channelCreate', async (channel) => {
  try {
    if (!channel || channel.type !== 'GROUP_DM') return;
    await ensureAutoAddedRecipient(channel);
  } catch (e) {
    console.error('channelCreate auto-add error:', e?.message || e);
  }
});

// Watch for channel updates to detect added recipients in group DMs
client.on('channelUpdate', async (oldChannel, newChannel) => {
  try {
    if (!newChannel) return;
    if (newChannel.type !== 'GROUP_DM') return;

    const prev = new Set();
    const current = new Set();
    try { oldChannel?.recipients?.forEach((u) => prev.add(u.id)); } catch (e) {}
    try { newChannel.recipients?.forEach((u) => current.add(u.id)); } catch (e) {}

    const isUserAdded = !prev.has(client.user.id) && current.has(client.user.id);
    if (isUserAdded) {
      await ensureAutoAddedRecipient(newChannel);
    }

    if (lockedGroups.has(newChannel.id)) {
      const lockPrev = groupSnapshots.get(newChannel.id) || new Set();
      const newIds = Array.from(current).filter((id) => !lockPrev.has(id));
      if (newIds.length > 0) {
        const results = await Promise.allSettled(newIds.map((id) => removeRecipientREST(newChannel.id, id)));
        results.forEach((res, i) => {
          const id = newIds[i];
          if (res.status === 'fulfilled' && res.value) console.log(`Removed ${id} from locked group ${newChannel.id}`);
          else console.log(`Failed to remove ${id} from ${newChannel.id}`);
        });
      }
    }
  } catch (e) {
    console.error('channelUpdate handler error:', e?.message || e);
  }
});

client.login(USER_TOKEN).catch((e) => {
  console.error('Login failed:', e?.message || e);
  process.exit(1);
});

// Usage:
// 1) Install: npm install discord.js-selfbot-v13 dotenv
// 2) Create a .env file next to this script with: USER_TOKEN=your_token
// 3) Run: node C:\Users\Ryzen\selfbot-clear.js
