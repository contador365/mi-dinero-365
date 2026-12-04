const reflectionKey = reading => reading.id || reading.reference;
const memory = new Map();

export function shuffleReflections(verses, previous = {}, random = Math.random) {
  const shuffled = [...verses];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const keys = new Set(shuffled.map(reflectionKey));
  const seen = new Set((Array.isArray(previous.seen) ? previous.seen : []).filter(id => keys.has(id)));
  if (keys.has(previous.last)) seen.add(previous.last);
  if (seen.size === keys.size) seen.clear();

  const unread = shuffled.filter(reading => !seen.has(reflectionKey(reading)));
  const first = unread.find(reading => reflectionKey(reading) !== previous.last) || unread[0];
  const readings = first ? [first, ...unread.filter(reading => reading !== first),
    ...shuffled.filter(reading => seen.has(reflectionKey(reading)))] : [];
  return {readings, seen};
}

export function openReflections(verses, reader) {
  const key = 'mi-dinero-365:reflexiones:v1:' + reader;
  let previous = memory.get(key) || {};
  try {
    previous = JSON.parse(localStorage.getItem(key)) || previous;
  } catch { /* Keep this tab's progress if storage is unavailable. */ }

  const {readings, seen} = shuffleReflections(verses, previous);
  return {
    readings,
    remember(reading) {
      const last = reflectionKey(reading);
      seen.add(last);
      const progress = {last, seen: [...seen]};
      memory.set(key, progress);
      try { localStorage.setItem(key, JSON.stringify(progress)); }
      catch { /* The next opening in this tab can still use progress. */ }
    }
  };
}

