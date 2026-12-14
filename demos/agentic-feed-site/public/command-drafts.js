// Shortcuts only supply text. The ordinary command form owns submission.
export function commandDraft(kind, { sample, interests = [], snapshot } = {}) {
  if (kind === 'focus') {
    const topic = sample ? '自然' : interests[0] || '当前话题';
    return { text: `这轮只看${topic}。`, topic, hint: '可以改成你想聚焦的主题，再发送。' };
  }
  if (kind === 'broaden') {
    return {
      text: sample ? '也看看科学和阅读。' : '保留当前话题，也看看相关的其他方向。',
      hint: '可以补充想看的其他方向，再发送。'
    };
  }
  // A prefetch already includes the latest command in recent_commands.
  const history = snapshot?.recent_commands || [];
  const previous = history.at(snapshot?.command ? -1 : -2)?.command;
  return {
    text: previous || '取消临时要求，按我平时的兴趣推荐。',
    hint: previous
      ? '已填入上一个方向的原话。重新发送不会回滚画像或还原卡片。'
      : '暂无更早的指令。发送后仅请求按平时兴趣推荐，不会回滚画像或还原卡片。'
  };
}

// Compare the rendered feed across the whole run, including any early deliveries.
export function feedChange(before, after, slate) {
  const added = new Set([...after].filter(id => !before.has(id)));
  const removed = [...before].filter(id => !after.has(id)).length;
  const topics = [...new Set(slate.filter(item => added.has(item.id)).map(item => item.topic).filter(Boolean))];
  const details = topics.length ? `（${topics.slice(0, 3).join('、')}${topics.length > 3 ? '等' : ''}）` : '';
  const summary = added.size || removed
    ? `本轮新增 ${added.size} 条${details}${removed ? `，移除 ${removed} 条未读` : ''}。`
    : '本轮没有新增或移除卡片。';
  return { added, summary };
}
