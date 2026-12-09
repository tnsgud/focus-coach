// 알림 문구 템플릿 (LLM 없음). 프리셋을 늘리려면 키만 추가한다.
const MESSAGES = {
  polite: ["지금 하던 '{task}' 이어서 해 볼까요?", "'{task}' 다시 시작해 볼까요?"],
  friend: ["님님 근데 아까 '{task}' 해야 한다고 안 함?", "'{task}' 하다 말았는데 괜찮은 거 맞음?"],
};

export function pickMessage(tone, task) {
  const list = MESSAGES[tone] || MESSAGES.polite;
  return list[Math.floor(Math.random() * list.length)].replace('{task}', task);
}
