// UI preferences apply to labels only. Lesson recordings keep their source language.
export function interfaceLanguage() {
  const supported = ["en", "ko"];
  const fragment = new URLSearchParams(location.hash.split("?")[1]);
  const requested =
    fragment.get("ui") ?? new URLSearchParams(location.search).get("ui");
  if (supported.includes(requested)) return requested;
  try {
    const saved = localStorage.getItem("synapbridge-ui-language");
    if (supported.includes(saved)) return saved;
  } catch {}
  for (const tag of navigator.languages ?? [navigator.language]) {
    const language = tag?.toLowerCase().split("-")[0];
    if (supported.includes(language)) return language;
  }
  return "en";
}

export function rememberLanguage(language) {
  try {
    localStorage.setItem("synapbridge-ui-language", language);
  } catch {}
  const [page, query] = location.hash.slice(1).split("?");
  const params = new URLSearchParams(query);
  params.set("ui", language);
  history.replaceState(history.state, "", "#" + page + "?" + params);
}
