// A YouTube channel's public feed (youtube.com/feeds/videos.xml: its 15 newest uploads,
// no API key, no quota), a playlist's (its first 15), and finding a channel's UC… id from its page. Used by the sync
// (its no-key fallback) and by the hourly check for new uploads (check-new.mjs).
import { extractChannelId, parseRssFeed } from './youtube-parse.mjs';

export async function scrapeChannelId(url) {
  const res = await fetch(url, { headers: { 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1' } });
  const id = extractChannelId(await res.text());
  if (!id) throw new Error(`Couldn't find a channel ID at ${url}`);
  return id;
}

/** The UC… id of a channel as parseChannel() gives it. */
export const channelId = (channel) => channel.id || scrapeChannelId(channel.url || `https://www.youtube.com/${channel.handle || `user/${channel.username}`}`);

/** The channel's feed: { id, title, videos } (parseRssFeed's videos). */
export async function channelFeed(channel) {
  const id = await channelId(channel);
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`);
  if (!res.ok) throw new Error(`RSS feed request failed (${res.status})`);
  return { id, ...parseRssFeed(await res.text()) };
}

/** A playlist's feed: its first 15 videos' ids, in its order (the no-key fallback). */
export async function playlistFeedIds(playlistId) {
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?playlist_id=${encodeURIComponent(playlistId)}`);
  if (!res.ok) throw new Error(`Playlist feed request failed (${res.status})`);
  return parseRssFeed(await res.text()).videos.map((v) => v.youtubeId);
}
