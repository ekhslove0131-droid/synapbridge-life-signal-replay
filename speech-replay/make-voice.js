// Windows Script Host. Render only the text passed by the fixture builder.
var args = WScript.Arguments;
if (args.length < 2 || args.length > 3) WScript.Quit(2);
var category = new ActiveXObject("SAPI.SpObjectTokenCategory");
category.SetId("HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Speech_OneCore\\Voices", false);
var language = args.length === 3 ? args.Item(2) : "ko";
if (language !== "en" && language !== "ko") throw new Error("Unsupported fixture language.");
var voices = category.EnumerateTokens(language === "en" ? "Language=409" : "Language=412", "");
if (!voices.Count) throw new Error("System voice unavailable for " + language);
var voice = new ActiveXObject("SAPI.SpVoice");
voice.Voice = voices.Item(0);
var file = new ActiveXObject("SAPI.SpFileStream");
file.Format.Type = 22; // 22.05 kHz, mono, 16-bit PCM
file.Open(args.Item(0), 3, false);
try {
    voice.AudioOutputStream = file;
    voice.Speak(args.Item(1), 0);
} finally {
    file.Close();
}
