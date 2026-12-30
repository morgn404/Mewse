// An explicit prefix also works on servers that kept the original search setting.
export const LOFI_DEFAULT_SUGGESTIONS = [
    "Lofi study beats",
    "Chill jazz piano",
    "Rain ambience",
    "Acoustic guitar",
    "Night drive synthwave",
    "Ocean waves",
    "Coffee shop beats",
    "Ambient piano",
].map(title => ({ name: `${title} · SoundCloud`, value: `sc: ${title}` }));
