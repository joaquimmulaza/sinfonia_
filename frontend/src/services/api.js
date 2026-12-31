const DEFAULT_API_BASE = "http://localhost:8000";

// Read at call time so the base URL can be configured per environment (VITE_API_URL).
const getApiBase = () => (import.meta.env.VITE_API_URL || DEFAULT_API_BASE).replace(/\/+$/, "");

const languageName = (language) => (language && language.name) || language;

export const LIMIT_MESSAGE = "Chegaste ao limite de músicas desta hora. Tenta outra vez daqui a pouco.";

const LIMITED_NETWORK_MESSAGE =
    "Não foi possível completar o pedido: a ligação falhou ou demorou demasiado. Tenta outra vez dentro de momentos.";

// The calls that spend the Gemini and YouTube quota; the Vercel firewall limits them per person.
const LIMITED_PATH = /^\/api\/(analyze|identify|video|lyrics\/analyze|lyrics\/[^/]+\/(translation|meaning))(\?|$)/;

async function request(path, options = {}) {
    let response;
    try {
        response = await fetch(`${getApiBase()}${path}`, options);
    } catch (error) {
        if (error?.name === "AbortError") throw error;
        console.error("Request failed:", error);
        if (navigator.onLine === false) {
            throw new Error("Estás offline. Liga-te à internet para analisar uma música nova.", { cause: error });
        }
        // The firewall's 429 carries no CORS headers, so the browser reports it as a failed request.
        throw new Error(LIMITED_PATH.test(path) ? LIMITED_NETWORK_MESSAGE : "Não foi possível contactar o servidor. Tenta outra vez.", { cause: error });
    }
    if (response.status === 429) {
        const error = new Error(LIMIT_MESSAGE);
        error.status = 429;
        throw error;
    }
    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const detail = typeof errorData.detail === "string" ? errorData.detail : null;
        const error = new Error(detail || `API Error: ${response.statusText}`);
        error.status = response.status;
        throw error;
    }
    return response.json();
}

const postJson = (path, body) => request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
});

// The API runs on functions that sleep when idle, and the first call wakes them (a few seconds).
// Called when a file is chosen, so the server is awake by the time the clip is sent. Once per page.
let warming = null;
export const warmUp = () => {
    if (!warming) {
        warming = fetch(`${getApiBase()}/api/health`).then(() => undefined, () => undefined);
    }
    return warming;
};

// Fallback: Gemini listens to the whole song.
export const analyzeMusic = ({ file, language }) => {
    const formData = new FormData();
    formData.append("file", file);
    formData.append("target_language", languageName(language));
    // Content-Type is left to the browser so it can set the multipart boundary.
    return request("/api/analyze", { method: "POST", body: formData });
};

// When the lyrics are not in the database: Gemini listens to a public YouTube video.
// Same path as the file upload, so the firewall's limit covers it.
export const analyzeVideo = ({ videoId, language }) => {
    const formData = new FormData();
    formData.append("video_id", videoId);
    formData.append("target_language", languageName(language));
    return request("/api/analyze", { method: "POST", body: formData });
};

export const searchSongs = (query, { signal } = {}) =>
    request(`/api/search?q=${encodeURIComponent(query.trim())}`, signal ? { signal } : {});

export const confirmSearch = ({ query, trackId, title, artist, duration }) =>
    postJson("/api/search/confirm", {
        query,
        track_id: trackId,
        title: title || "",
        artist: artist || "",
        duration: duration ?? null,
    }).catch(() => undefined);

export const resolveLink = (url) => postJson("/api/resolve-link", { url: url.trim() });

export const identifySong = (clip) => {
    const formData = new FormData();
    formData.append("file", clip, "clip.wav");
    return request("/api/identify", { method: "POST", body: formData });
};

export const analyzeLyrics = ({ trackId, language }) =>
    postJson("/api/lyrics/analyze", { track_id: trackId, target_language: languageName(language) });

// Progressive loading: lyrics first (about a second), then translation and meaning side by side.
const lyricsMetaQuery = (meta) => {
    if (!meta || !(meta.title || meta.artist)) return "";
    const params = new URLSearchParams();
    if (meta.title) params.set("title", meta.title);
    if (meta.artist) params.set("artist", meta.artist);
    if (meta.duration > 0) params.set("duration", String(Math.round(meta.duration)));
    const qs = params.toString();
    return qs ? `?${qs}` : "";
};

export const SYNTHETIC_TRACK_BASE = 1500000000;
export const lyricsMetaFor = (track) =>
    track && Number(track.id) >= SYNTHETIC_TRACK_BASE
        ? { title: track.title, artist: track.artist, duration: track.duration }
        : undefined;

export const getLyrics = (trackId, meta) =>
    request(`/api/lyrics/${encodeURIComponent(trackId)}${lyricsMetaQuery(meta)}`);

export const getTranslation = (trackId, language, meta) => {
    const params = new URLSearchParams({ lang: languageName(language) });
    if (meta?.title) params.set("title", meta.title);
    if (meta?.artist) params.set("artist", meta.artist);
    return request(`/api/lyrics/${encodeURIComponent(trackId)}/translation?${params}`);
};

export const getMeaning = (trackId, language, meta) => {
    const params = new URLSearchParams({ lang: languageName(language) });
    if (meta?.title) params.set("title", meta.title);
    if (meta?.artist) params.set("artist", meta.artist);
    return request(`/api/lyrics/${encodeURIComponent(trackId)}/meaning?${params}`);
};

// The song on YouTube (its audio upload first) to play inside the app; { video_id: null } when there is none.
export const getVideo = (title, artist, duration) => {
    const params = new URLSearchParams({ title: title || "", artist: artist || "" });
    if (duration > 0) params.set("duration", String(Math.round(duration)));
    return request(`/api/video?${params}`);
};

export const getSpotifyConfig = () => request("/api/spotify/config");

export const getSpotifyAuthUrl = (language = "Portuguese") =>
    request(`/api/spotify/auth-url?language=${encodeURIComponent(language)}`);

export const getSpotifyNowPlaying = (connectionId) =>
    request(`/api/spotify/now-playing?connection_id=${encodeURIComponent(connectionId)}`);

export const subscribePush = ({ connectionId, endpoint, keys, language }) =>
    postJson("/api/push/subscribe", {
        connection_id: connectionId,
        endpoint,
        keys,
        language,
    });

export const unsubscribePush = ({ connectionId, endpoint }) =>
    postJson("/api/push/unsubscribe", {
        connection_id: connectionId,
        endpoint: endpoint || undefined,
    });

export const disconnectSpotify = (connectionId) =>
    postJson("/api/spotify/disconnect", { connection_id: connectionId });
