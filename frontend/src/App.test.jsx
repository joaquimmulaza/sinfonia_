import { act, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Home from './components/home/Home';
import App from './App';
import * as api from './services/api';
import * as audioClip from './lib/audioClip';

vi.mock('./services/api', () => ({
    analyzeMusic: vi.fn(),
    analyzeVideo: vi.fn(),
    analyzeLyrics: vi.fn(),
    getLyrics: vi.fn(),
    getTranslation: vi.fn(),
    getVideo: vi.fn(),
    getMeaning: vi.fn(),
    identifySong: vi.fn(),
    resolveLink: vi.fn(),
    searchSongs: vi.fn(),
    confirmSearch: vi.fn(() => Promise.resolve()),
    lyricsMetaFor: (track) => (track && Number(track.id) >= 1500000000
        ? { title: track.title, artist: track.artist, duration: track.duration }
        : undefined),
    warmUp: vi.fn(),
    getSpotifyConfig: vi.fn(() => Promise.resolve({ spotify_configured: false, push_configured: false, vapid_public_key: null })),
    getSpotifyAuthUrl: vi.fn(),
    getSpotifyNowPlaying: vi.fn(),
    subscribePush: vi.fn(),
    unsubscribePush: vi.fn(),
    disconnectSpotify: vi.fn(),
}));

vi.mock('./lib/audioClip', () => ({ makeClip: vi.fn() }));

// Phones by default: no media query matches.
window.matchMedia = function () {
    return { matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } };
};
window.URL.createObjectURL = vi.fn().mockReturnValue('blob:mock-url');
window.URL.revokeObjectURL = vi.fn();
window.HTMLElement.prototype.scrollIntoView = vi.fn();

const RESULT = {
    lyrics: [{ time: "0:05.00", text: "Mama, just killed a man" }],
    translation: [{ time: "0:05.00", text: "Mama, acabei de matar um homem" }],
    meaning: {
        summary: "A profound song about regret and existensialism.",
        context: "Bohemian Rhapsody by Queen",
        sentiment: "Melancholic",
        emoji: "🎭",
        metaphors: [{ text: "Silhouetto", explanation: "Shadow of a man" }]
    },
    source: "lrclib", title: "Bohemian Rhapsody", artist: "Queen", synced: true,
};

const CANDIDATES = {
    query: "queen bohemian",
    candidates: [{ id: 42, title: "Bohemian Rhapsody", artist: "Queen", album: "A Night at the Opera", duration: 354, synced: true }],
};

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    try {
        window.history.replaceState(null, '', '/');
    } catch { /* ignore */ }
});

// The app loads lyrics first, then translation and meaning separately.
function mockLyricsFlow(result) {
    const synced = result.synced !== false;
    api.getLyrics.mockResolvedValue({
        track_id: 42,
        title: result.title,
        artist: result.artist,
        synced,
        has_timestamps: result.has_timestamps ?? synced,
        source: result.source || 'lrclib',
        lyrics: result.lyrics,
    });
    api.getTranslation.mockResolvedValue({ translation: result.translation });
    api.getMeaning.mockResolvedValue({ meaning: result.meaning, expressions: result.expressions || [] });
    api.getVideo.mockResolvedValue({ video_id: null });
}

describe('Home', () => {
    it('starts on search and sends the query with the language', async () => {
        const user = userEvent.setup();
        const onAnalyze = vi.fn();
        render(<Home onAnalyze={onAnalyze} />);

        // Empty, the field offers a file and listening around you; the send button comes with the text.
        expect(screen.queryByRole('button', { name: /ver o significado/i })).toBeNull();
        expect(screen.getByRole('button', { name: /escolher um ficheiro/i })).toBeInTheDocument();

        await user.type(screen.getByLabelText(/nome da música/i), 'queen bohemian');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));

        expect(onAnalyze).toHaveBeenCalledWith({ mode: 'search', query: 'queen bohemian', language: expect.objectContaining({ id: 'pt', name: 'Portuguese' }) });
    });

    it('accepts Spotify and YouTube links only', async () => {
        const user = userEvent.setup();
        const onAnalyze = vi.fn();
        render(<Home onAnalyze={onAnalyze} />);
        const input = screen.getByLabelText(/nome da música ou link/i);
        await user.type(input, 'https://example.com/song');
        expect(screen.getByRole('button', { name: /ver o significado/i })).toBeDisabled();
        expect(screen.getByText(/cola um link/i)).toBeInTheDocument();

        await user.clear(input);
        await user.type(input, 'https://youtu.be/fJ9rUzIMcZQ');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        expect(onAnalyze).toHaveBeenCalledWith(expect.objectContaining({ mode: 'link', url: 'https://youtu.be/fJ9rUzIMcZQ' }));
    });

    it('accepts audio files', async () => {
        const user = userEvent.setup();
        const onAnalyze = vi.fn();
        render(<Home onAnalyze={onAnalyze} initialMode="file" />);

        const file = new File(['dummy content'], 'test.m4a', { type: 'audio/mp4' });
        fireEvent.change(document.getElementById('file-upload'), { target: { files: [file] } });
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));

        expect(onAnalyze).toHaveBeenCalledWith(expect.objectContaining({ mode: 'file', file }));
    });

    it('rejects invalid file types with an inline message', () => {
        render(<Home onAnalyze={vi.fn()} initialMode="file" />);

        const file = new File(['dummy content'], 'test.txt', { type: 'text/plain' });
        fireEvent.change(document.getElementById('file-upload'), { target: { files: [file] } });

        expect(screen.getByRole('alert')).toHaveTextContent(/não é de áudio/i);
        expect(screen.queryByRole('button', { name: /ver o significado/i })).toBeNull();
    });

    it('opens the file picker from the keyboard, and recognises a link in the same field', async () => {
        const user = userEvent.setup();
        render(<Home onAnalyze={vi.fn()} />);

        const input = document.getElementById('file-upload');
        const clickSpy = vi.spyOn(input, 'click');
        screen.getByRole('button', { name: /escolher um ficheiro/i }).focus();
        await user.keyboard('{Enter}');
        expect(clickSpy).toHaveBeenCalled();

        await user.type(screen.getByLabelText(/nome da música ou link/i), 'https://youtu.be/fJ9rUzIMcZQ');
        expect(screen.getByText(/link do youtube reconhecido/i)).toBeInTheDocument();
        await waitFor(() => expect(screen.queryByRole('button', { name: /escolher um ficheiro/i })).toBeNull());
    });

    it('shows Detetar with a visible label and the same focus ring as the file button', () => {
        render(<Home onAnalyze={vi.fn()} onDetect={() => {}} />);
        const detect = screen.getByRole('button', { name: 'Detetar a música que estás a ouvir' });
        expect(detect).toHaveTextContent('Detetar');
        expect(detect.className).toMatch(/focus-visible:ring-2/);
        expect(detect.className).toMatch(/focus-visible:ring-ring/);
        expect(screen.queryByRole('button', { name: /detetar o que estás a ouvir/i })).toBeNull();
    });
});

describe('App flows', () => {
    it('search: shows matches, then lyrics, translation and meaning', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        mockLyricsFlow(RESULT);
        render(<App />);

        await user.type(screen.getByLabelText(/nome da música/i), 'queen bohemian');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));

        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));

        await waitFor(() => {
            expect(screen.getByText(/Mama, just killed a man/i)).toBeInTheDocument();
            expect(screen.getByText(/Mama, acabei de matar um homem/i)).toBeInTheDocument();
            expect(screen.getByText(/A profound song about regret/i)).toBeInTheDocument();
        }, { timeout: 3000 });
        expect(api.searchSongs).toHaveBeenCalledWith('queen bohemian', expect.objectContaining({ signal: expect.any(AbortSignal) }));
        expect(api.getLyrics).toHaveBeenCalledWith(42);
        expect(api.getTranslation).toHaveBeenCalledWith(42, expect.objectContaining({ name: 'Portuguese' }));
        expect(api.getMeaning).toHaveBeenCalledWith(42, expect.objectContaining({ name: 'Portuguese' }));
        // No audio file: no player is shown.
        expect(document.querySelector('audio')).toBeNull();
    });

    it('link: resolves the link and lists matches', async () => {
        const user = userEvent.setup();
        api.resolveLink.mockResolvedValue(CANDIDATES);
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música ou link/i), 'https://open.spotify.com/track/7tFiyTwD0nx5a1eklYtX2J');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));

        expect(await screen.findByRole('button', { name: /bohemian rhapsody/i })).toBeInTheDocument();
        expect(api.resolveLink).toHaveBeenCalledWith('https://open.spotify.com/track/7tFiyTwD0nx5a1eklYtX2J');
    });

    const HEARD = { ...RESULT, source: 'gemini_video', title: 'Real Shit', artist: 'ZeneG' };
    const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b }); return { promise, resolve, reject } };
    const pasteLink = async (user, url) => {
        await user.type(screen.getByLabelText(/nome da música ou link/i), url);
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
    };

    it('youtube link with no lyrics in the database: listens to the video straight away', async () => {
        const user = userEvent.setup();
        const listening = deferred();
        api.resolveLink.mockResolvedValue({ query: 'ZeneG Zboy999 Real Shit', candidates: [], video_id: 'abcdefghijk' });
        api.analyzeVideo.mockReturnValue(listening.promise);
        render(<App />);
        await pasteLink(user, 'https://youtu.be/abcdefghijk');

        expect(await screen.findByText(/não está na base de letras\. pode levar até um minuto/i)).toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/a ouvir o vídeo/i));
        expect(api.analyzeVideo).toHaveBeenCalledWith({ videoId: 'abcdefghijk', language: expect.anything() });

        listening.resolve(HEARD);
        expect(await screen.findByText(/letra ouvida no vídeo, tradução e sentido por ia/i)).toBeInTheDocument();
        expect(screen.queryByText(/experimenta colar o link/i)).not.toBeInTheDocument();
    });

    it('spotify link with no lyrics: finds the song on YouTube, shows it, then listens', async () => {
        const user = userEvent.setup();
        const listening = deferred();
        api.resolveLink.mockResolvedValue({ query: 'Adele Hello', candidates: [], video_id: null, link_title: 'Hello', link_artist: 'Adele' });
        api.getVideo.mockResolvedValue({ video_id: 'YQHsXMglC9A', title: 'Adele - Hello (Official Audio)', channel: 'Adele' });
        api.analyzeVideo.mockReturnValue(listening.promise);
        render(<App />);
        await pasteLink(user, 'https://open.spotify.com/track/4sPmO7WMQUAf45kwMOtONw');

        expect(await screen.findByText('Adele - Hello (Official Audio)')).toBeInTheDocument();
        expect(screen.getByText(/o spotify não deixa ouvir a música inteira/i)).toBeInTheDocument();
        expect(api.getVideo).toHaveBeenCalledWith('Hello', 'Adele');
        expect(api.analyzeVideo).toHaveBeenCalledWith({ videoId: 'YQHsXMglC9A', language: expect.anything() });

        // "Não é esta": stop and search by name instead.
        await user.click(screen.getByRole('button', { name: /não é esta/i }));
        expect(await screen.findByLabelText(/nome da música/i)).toBeInTheDocument();
        listening.resolve(HEARD);
        await new Promise((r) => setTimeout(r, 0));
        expect(screen.queryByText(/letra ouvida no vídeo/i)).not.toBeInTheDocument();
    });

    it('spotify link with no lyrics and nothing on YouTube: says so without asking for the link again', async () => {
        const user = userEvent.setup();
        api.resolveLink.mockResolvedValue({ query: 'X Y', candidates: [], video_id: null, link_title: 'Y', link_artist: 'X' });
        api.getVideo.mockResolvedValue({ video_id: null });
        render(<App />);
        await pasteLink(user, 'https://open.spotify.com/track/4sPmO7WMQUAf45kwMOtONw');

        expect(await screen.findByText(/ainda não temos a letra desta versão/i)).toBeInTheDocument();
        expect(screen.getByText(/ainda não está na base de letras/i)).toBeInTheDocument();
        expect(api.analyzeVideo).not.toHaveBeenCalled();
    });

    it('a video the app cannot listen to: says why, then offers the file or the name', async () => {
        const user = userEvent.setup();
        api.resolveLink.mockResolvedValue({ query: 'q', candidates: [], video_id: 'abcdefghijk' });
        api.analyzeVideo.mockRejectedValue(new Error('This video is private or unlisted.'));
        render(<App />);
        await pasteLink(user, 'https://youtu.be/abcdefghijk');

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent(/não conseguimos ouvir este vídeo/i);
        expect(alert).toHaveTextContent(/só conseguimos ouvir vídeos públicos com até 10 minutos\. este vídeo é privado ou não listado/i);
        await user.click(screen.getByRole('button', { name: /carregar o ficheiro/i }));
        expect(screen.getByText(/escolhe ou arrasta o ficheiro/i)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /escolher um ficheiro/i })).toHaveFocus();
    });

    it('gemini busy: «Tentar outra vez» comes first and listens again', async () => {
        const user = userEvent.setup();
        api.resolveLink.mockResolvedValue({ query: 'q', candidates: [], video_id: 'abcdefghijk' });
        api.analyzeVideo.mockRejectedValueOnce(new Error('Gemini is busy right now. Please try again in a few minutes.'));
        api.analyzeVideo.mockResolvedValueOnce(HEARD);
        render(<App />);
        await pasteLink(user, 'https://youtu.be/abcdefghijk');

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent(/o gemini está com muitos pedidos neste momento/i);
        const buttons = screen.getAllByRole('button').map((b) => b.textContent);
        expect(buttons.indexOf('Tentar outra vez')).toBeLessThan(buttons.indexOf('Carregar o ficheiro'));
        await user.click(screen.getByRole('button', { name: /tentar outra vez/i }));
        expect(await screen.findByText(/letra ouvida no vídeo/i)).toBeInTheDocument();
        expect(api.analyzeVideo).toHaveBeenCalledTimes(2);
    });

    it('server out of reach while listening: keeps the words and offers «Tentar outra vez»', async () => {
        const user = userEvent.setup();
        const unreachable = 'Não foi possível completar o pedido: a ligação falhou ou demorou demasiado. Tenta outra vez dentro de momentos.';
        api.resolveLink.mockResolvedValue({ query: 'q', candidates: [], video_id: 'abcdefghijk' });
        api.analyzeVideo.mockRejectedValueOnce(new Error(unreachable));
        api.analyzeVideo.mockResolvedValueOnce(HEARD);
        render(<App />);
        await pasteLink(user, 'https://youtu.be/abcdefghijk');

        expect(await screen.findByRole('alert')).toHaveTextContent(/não foi possível completar o pedido/i);
        await user.click(screen.getByRole('button', { name: /tentar outra vez/i }));
        expect(await screen.findByText(/letra ouvida no vídeo/i)).toBeInTheDocument();
    });

    it('a private video offers no «Tentar outra vez»', async () => {
        const user = userEvent.setup();
        api.resolveLink.mockResolvedValue({ query: 'q', candidates: [], video_id: 'abcdefghijk' });
        api.analyzeVideo.mockRejectedValue(new Error('This video is private or unlisted.'));
        render(<App />);
        await pasteLink(user, 'https://youtu.be/abcdefghijk');
        await screen.findByRole('alert');
        expect(screen.queryByRole('button', { name: /tentar outra vez/i })).not.toBeInTheDocument();
    });

    it('a song already in the chosen language: only the lyrics, two tabs, no «tradução» in the source line', async () => {
        const user = userEvent.setup();
        api.resolveLink.mockResolvedValue({ query: 'q', candidates: [], video_id: 'abcdefghijk' });
        api.analyzeVideo.mockResolvedValue({
            ...HEARD,
            same_language: true,
            translation: HEARD.lyrics.map((line) => ({ time: line.time, text: '' })),
        });
        render(<App />);
        await pasteLink(user, 'https://youtu.be/abcdefghijk');

        expect(await screen.findByText(/letra ouvida no vídeo, sentido por ia/i)).toBeInTheDocument();
        expect(screen.getByText(/esta música já está em português, por isso não há tradução/i)).toBeInTheDocument();
        expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Letra', 'Karaoke']);
        expect(screen.queryByText(/Mama, acabei de matar um homem/i)).not.toBeInTheDocument();
    });

    it('search: the translation answer can say the song is already in the language', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        mockLyricsFlow(RESULT);
        api.getTranslation.mockResolvedValue({ translation: RESULT.translation, same_language: true });
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen bohemian');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        expect(await screen.findByText(/por isso não há tradução/i)).toBeInTheDocument();
        expect(screen.queryByText(/Mama, acabei de matar um homem/i)).not.toBeInTheDocument();
    });

    it('link with matches that are not the song: "Não é nenhuma destas" listens to the video', async () => {
        const user = userEvent.setup();
        api.resolveLink.mockResolvedValue({ ...CANDIDATES, video_id: 'abcdefghijk' });
        api.analyzeVideo.mockResolvedValue(HEARD);
        render(<App />);
        await pasteLink(user, 'https://youtu.be/abcdefghijk');

        await user.click(await screen.findByRole('button', { name: /não é nenhuma destas: ouvir o vídeo/i }));
        expect(api.analyzeVideo).toHaveBeenCalledWith({ videoId: 'abcdefghijk', language: expect.anything() });
        // The database had songs, so the waiting screen doesn't say this one is missing from it.
        expect(screen.queryByText(/não está na base de letras/i)).not.toBeInTheDocument();
        expect(await screen.findByText(/letra ouvida no vídeo/i)).toBeInTheDocument();
    });

    it('search with no lyrics found: suggests pasting a link', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue({ query: 'zzz unknown', candidates: [] });
        render(<App />);

        await user.type(screen.getByRole('searchbox'), 'zzz unknown');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));

        expect(await screen.findByRole('heading', { name: /não encontrámos esta música com esse nome/i })).toBeInTheDocument();
    });

    it('file: sends only a clip to identify, then plays along with the local file', async () => {
        const user = userEvent.setup();
        const clip = new Blob(['wav'], { type: 'audio/wav' });
        audioClip.makeClip.mockResolvedValue(clip);
        api.identifySong.mockResolvedValue({ ...CANDIDATES, identified_title: 'Bohemian Rhapsody', identified_artist: 'Queen' });
        mockLyricsFlow(RESULT);
        render(<App />);
        const file = new File(['dummy content'], 'bohemian.mp3', { type: 'audio/mpeg' });
        fireEvent.change(document.getElementById('file-upload'), { target: { files: [file] } });
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));

        expect(await screen.findByText(/parece ser/i)).toBeInTheDocument();
        expect(api.identifySong).toHaveBeenCalledWith(clip);
        expect(api.analyzeMusic).not.toHaveBeenCalled();

        await user.click(screen.getByRole('button', { name: /bohemian rhapsody/i }));
        await screen.findByText(/Mama, just killed a man/i);
        expect(document.querySelector('audio')).not.toBeNull();
        expect(api.getVideo).not.toHaveBeenCalled();
    });

    it('file: prepares the clip and wakes the server as soon as the file is chosen', async () => {
        const user = userEvent.setup();
        const clip = new Blob(['wav'], { type: 'audio/wav' });
        audioClip.makeClip.mockResolvedValue(clip);
        api.identifySong.mockResolvedValue(CANDIDATES);
        render(<App />);
        const file = new File(['dummy content'], 'bohemian.mp3', { type: 'audio/mpeg' });
        fireEvent.change(document.getElementById('file-upload'), { target: { files: [file] } });

        // Before the button is pressed: the clip is being made and the server is starting.
        expect(audioClip.makeClip).toHaveBeenCalledWith(file);
        expect(api.warmUp).toHaveBeenCalled();

        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        expect(await screen.findByRole('button', { name: /bohemian rhapsody/i })).toBeInTheDocument();
        // The clip made in advance is the one sent; the song is not decoded twice.
        expect(audioClip.makeClip).toHaveBeenCalledTimes(1);
        expect(api.identifySong).toHaveBeenCalledWith(clip);
    });

    it('file not recognised: says so without naming a song, and offers search by name or the whole song', async () => {
        const user = userEvent.setup();
        audioClip.makeClip.mockResolvedValue(new Blob(['wav']));
        api.identifySong.mockResolvedValue({ query: '', candidates: [], recognized: false });
        render(<App />);
        const file = new File(['dummy content'], 'ruido.mp3', { type: 'audio/mpeg' });
        fireEvent.change(document.getElementById('file-upload'), { target: { files: [file] } });
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));

        expect(await screen.findByRole('heading', { name: /não reconhecemos esta música/i })).toBeInTheDocument();
        expect(screen.queryByText(/parece ser/i)).toBeNull();
        expect(screen.getByRole('button', { name: /ouvir a música toda/i })).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /pesquisar pelo nome/i }));
        expect(screen.getByLabelText(/nome da música/i)).toBeInTheDocument();
    });

    it('file not found: falls back to the full-song analysis', async () => {
        const user = userEvent.setup();
        audioClip.makeClip.mockResolvedValue(new Blob(['wav']));
        api.identifySong.mockResolvedValue({ query: '', candidates: [] });
        api.analyzeMusic.mockResolvedValue({ ...RESULT, source: 'gemini_audio', title: null, artist: null });
        render(<App />);
        const file = new File(['dummy content'], 'minha musica.mp3', { type: 'audio/mpeg' });
        fireEvent.change(document.getElementById('file-upload'), { target: { files: [file] } });
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));

        await user.click(await screen.findByRole('button', { name: /ouvir a música toda/i }));
        expect(await screen.findByRole('heading', { name: 'minha musica' })).toBeInTheDocument();
        expect(api.analyzeMusic).toHaveBeenCalledWith({ file, language: expect.objectContaining({ id: 'pt', name: 'Portuguese' }) });
    });

    it('the song screen fills the whole height, so its waiting state stays centred', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        mockLyricsFlow(RESULT);
        render(<App />);

        await user.type(screen.getByLabelText(/nome da música/i), 'queen bohemian');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        await screen.findByText(/Mama, just killed a man/i);

        const shell = document.querySelector('#root-results');
        expect(shell).not.toBeNull();
        expect(shell.className).toMatch(/\bflex\b/);
        expect(shell.className).toMatch(/\bflex-col\b/);
    });

    it('saves results and reopens them from the recent list', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        mockLyricsFlow(RESULT);
        render(<App />);

        await user.type(screen.getByLabelText(/nome da música/i), 'queen');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        await screen.findByText(/Mama, just killed a man/i);

        await user.click(screen.getByRole('button', { name: /voltar ao início/i }));
        await user.click(screen.getByRole('button', { name: /^bohemian rhapsody/i }));
        expect(await screen.findByText(/Mama, just killed a man/i)).toBeInTheDocument();
        expect(api.getLyrics).toHaveBeenCalledTimes(1);
    });

    it('shows the server error message', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockRejectedValue(new Error('The lyrics service is not responding. Please try again.'));
        render(<App />);

        await user.type(screen.getByLabelText(/nome da música/i), 'queen');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));

        expect(await screen.findByRole('alert')).toHaveTextContent(/pesquisa está temporariamente indisponível/i);
        expect(screen.getByLabelText(/nome da música/i)).toHaveValue('queen');
    });

    it('says the song name was not found when search is empty', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue({ query: 'zzz unknown', candidates: [] });
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'zzz unknown');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        expect(await screen.findByText('Não encontrámos esta música com esse nome. Tenta título e artista, ou cola um link.')).toBeInTheDocument();
        expect(screen.queryByText(/esta música não existe/i)).not.toBeInTheDocument();
    });

    it('says search is temporarily unavailable without claiming the song is missing', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue({
            query: 'Os Kiezos Muxima',
            candidates: [],
            status: 'unavailable',
            message: 'A pesquisa está temporariamente indisponível. Tenta novamente.',
        });
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'Os Kiezos Muxima');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        expect(await screen.findByText('A pesquisa está temporariamente indisponível. Tenta novamente.')).toBeInTheDocument();
        expect(screen.queryByText(/não encontrámos esta música/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/esta música não existe/i)).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: /voltar/i }));
        expect(screen.getByLabelText(/nome da música/i)).toHaveValue('Os Kiezos Muxima');
    });

    it('asks which version when several matches come back', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue({
            query: 'queen bohemian',
            candidates: [
                CANDIDATES.candidates[0],
                { id: 43, title: 'Bohemian Rhapsody (Live)', artist: 'Queen', duration: 360, synced: true },
            ],
        });
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen bohemian');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        expect(await screen.findByText('Encontrámos algumas versões. Qual é a tua?')).toBeInTheDocument();
    });

    it('while lyrics take longer, says it is looking in other sources', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        let resolveLyrics;
        api.getLyrics.mockReturnValue(new Promise((resolve) => { resolveLyrics = resolve; }));
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen bohemian');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        expect(await screen.findByText(/A procurar a letra/)).toBeInTheDocument();
        expect(await screen.findByText(/A procurar a letra noutras fontes/, {}, { timeout: 2500 })).toBeInTheDocument();
        resolveLyrics({
            track_id: 42, title: RESULT.title, artist: RESULT.artist, synced: true,
            has_timestamps: true, source: 'musixmatch', lyrics: RESULT.lyrics,
        });
        api.getTranslation.mockResolvedValue({ translation: RESULT.translation });
        api.getMeaning.mockResolvedValue({ meaning: RESULT.meaning, expressions: [] });
        api.getVideo.mockResolvedValue({ video_id: null });
        expect(await screen.findByText(/Mama, just killed a man/i)).toBeInTheDocument();
    });

    it('after a picked song has no lyrics, says this version has none', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        const err = new Error('No lyrics found for this song.');
        err.status = 404;
        api.getLyrics.mockRejectedValue(err);
        api.getVideo.mockResolvedValue({ video_id: null });
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen bohemian');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        expect(api.getVideo).toHaveBeenCalled();
        expect(api.analyzeVideo).not.toHaveBeenCalled();
        expect(await screen.findByRole('alert')).toHaveTextContent(/ainda não temos a letra desta versão/i);
    });

    it('after text sources miss, listens to the YouTube video instead of stopping', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        const err = new Error('No lyrics found for this song.');
        err.status = 404;
        api.getLyrics.mockRejectedValue(err);
        api.getVideo.mockResolvedValue({ video_id: 'abcdefghijk', title: 'Bohemian Rhapsody', channel: 'Queen' });
        const listening = deferred();
        api.analyzeVideo.mockReturnValue(listening.promise);
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen bohemian');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        expect(await screen.findByText(/não está na base de letras\. pode levar até um minuto/i)).toBeInTheDocument();
        listening.resolve({ ...RESULT, source: 'gemini_video' });
        expect(await screen.findByText(/letra ouvida no vídeo/i)).toBeInTheDocument();
        expect(api.analyzeVideo).toHaveBeenCalledWith({ videoId: 'abcdefghijk', language: expect.anything() });
        expect(screen.queryByText(/ainda não temos a letra desta versão/i)).not.toBeInTheDocument();
        expect(screen.queryByText(/esta música não existe/i)).not.toBeInTheDocument();
    });

    it('keeps a Gemini limit while listening as a temporary error, not as missing lyrics', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        const err = new Error('No lyrics found for this song.');
        err.status = 404;
        api.getLyrics.mockRejectedValue(err);
        api.getVideo.mockResolvedValue({ video_id: 'abcdefghijk', title: 'Bohemian Rhapsody', channel: 'Queen' });
        const busy = new Error('Gemini quota reached. Please try again later.');
        busy.status = 429;
        api.analyzeVideo.mockRejectedValue(busy);
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen bohemian');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        expect(await screen.findByText(/não conseguimos ouvir este vídeo/i)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /tentar outra vez/i })).toBeInTheDocument();
        expect(screen.queryByText(/ainda não temos a letra desta versão/i)).not.toBeInTheDocument();
    });
});

describe('Expressions and karaoke', () => {
    const WITH_EXPRESSIONS = {
        ...RESULT,
        lyrics: [
            { time: '0:00.50', text: 'Easy come, easy go' },
            { time: '0:04.00', text: 'Will you let me go?' },
        ],
        translation: [
            { time: '0:00.50', text: 'Vem fácil, vai fácil' },
            { time: '0:04.00', text: 'Vais deixar-me ir?' },
        ],
        expressions: [{ line_index: 0, phrase: 'easy come, easy go', explanation: 'Não dar importância ao que se ganha ou perde.' }],
    };

    async function openResult(user) {
        api.searchSongs.mockResolvedValue(CANDIDATES);
        mockLyricsFlow(WITH_EXPRESSIONS);
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        await screen.findByText(/Vais deixar-me ir/);
    }

    it('shows the meaning of an expression when tapped', async () => {
        const user = userEvent.setup();
        await openResult(user);

        await user.click(screen.getByRole('button', { name: 'Easy come, easy go' }));
        expect(screen.getByRole('note')).toHaveTextContent(/Não dar importância/);

        await user.click(screen.getByRole('button', { name: /fechar explicação/i }));
        expect(screen.queryByRole('note')).toBeNull();
    });

    it('karaoke shows the current line with its translation, following the clock', async () => {
        const user = userEvent.setup();
        await openResult(user);

        await user.click(screen.getByRole('tab', { name: /karaoke/i }));
        const karaoke = screen.getByRole('region', { name: /modo karaoke/i });
        expect(karaoke).toHaveTextContent('Vem fácil, vai fácil');

        for (let i = 0; i < 16; i++) await user.click(screen.getByRole('button', { name: /adiantar um quarto de segundo/i }));
        await waitFor(() => expect(karaoke).toHaveTextContent('Vais deixar-me ir?'));
        expect(karaoke).toHaveTextContent('Will you let me go?');
    });

    it('karaoke is off for lyrics without times', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        mockLyricsFlow({ ...WITH_EXPRESSIONS, synced: false, has_timestamps: false });
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        await screen.findByText(/Vais deixar-me ir/);

        expect(screen.getByRole('tab', { name: /karaoke/i })).toBeDisabled();
        expect(screen.getByText(/letra sem sincronização/i)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /tocar/i })).toBeNull();
    });

    it('passes lyrics source from the API into the song screen badge', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        mockLyricsFlow({ ...RESULT, source: 'lyrica' });
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen bohemian');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        await screen.findByText(/Mama, just killed a man/i);
        expect(screen.getByTitle(/fonte da letra: Lyrica/i)).toHaveTextContent('Lyrica');
    });
});

describe('Phone layout', () => {
    const PHONE = {
        ...RESULT,
        lyrics: [{ time: '0:01.00', text: 'Spill the beans' }, { time: '0:03.00', text: 'Second line' }],
        translation: [{ time: '0:01.00', text: 'Conta tudo' }, { time: '0:03.00', text: 'Segunda linha' }],
        expressions: [{ line_index: 0, phrase: 'Spill the beans', explanation: 'Revelar um segredo.' }],
        meaning: { ...RESULT.meaning, context: 'Contexto longo', metaphors: [{ text: 'Silhouetto', explanation: 'Sombra' }] },
    };

    beforeEach(() => {
        window.matchMedia = (query) => ({
            matches: query.includes('max-width'),
            addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { },
        });
    });

    afterEach(() => {
        window.matchMedia = () => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } });
    });

    it('shows each line with its translation under it, a collapsible meaning card, and tappable expressions', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        mockLyricsFlow(PHONE);
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));

        const section = await screen.findByRole('region', { name: /letra e tradução/i });
        expect(section).toHaveTextContent(/Spill the beans\s*Conta tudo/);
        expect(screen.queryByText('Letra original')).toBeNull();

        // Folded: in the page so it can open smoothly, but out of reach.
        expect(screen.getByText('Contexto longo').closest('[inert]')).not.toBeNull();
        await user.click(screen.getByRole('button', { name: /ver contexto e metáforas/i }));
        expect(screen.getByText('Contexto longo').closest('[inert]')).toBeNull();

        await user.click(screen.getByRole('button', { name: 'Spill the beans' }));
        expect(screen.getByRole('note')).toHaveTextContent(/Revelar um segredo/);
    });
});

describe('Lyrics layout and one-tap sync', () => {
    const SONG = {
        ...RESULT,
        lyrics: [
            { time: '0:10.00', text: 'First line' },
            { time: '0:20.00', text: 'Second line' },
            { time: '0:30.00', text: 'Third line' },
        ],
        translation: [
            { time: '0:10.00', text: 'Primeira linha' },
            { time: '0:20.00', text: 'Segunda linha' },
            { time: '0:30.00', text: 'Terceira linha' },
        ],
        expressions: [],
    };

    async function open(user, data = SONG) {
        api.searchSongs.mockResolvedValue(CANDIDATES);
        mockLyricsFlow(data);
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        await screen.findByText('Terceira linha');
    }

    it('switches between lyrics and side by side, and remembers the choice', async () => {
        const user = userEvent.setup();
        await open(user);

        expect(screen.getByRole('tab', { name: /^letra$/i })).toHaveAttribute('aria-selected', 'true');
        await user.click(screen.getByRole('tab', { name: /lado a lado/i }));
        expect(screen.getByRole('tab', { name: /lado a lado/i })).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText('Original')).toBeInTheDocument();
        expect(localStorage.getItem('sinfonia:layout')).toBe('side');
    });

    it('tapping a line opens it, and the song can start from there', async () => {
        const user = userEvent.setup();
        await open(user);

        await user.click(screen.getByText('Second line'));
        const sheet = screen.getByRole('dialog', { name: /este verso/i });
        expect(sheet).toHaveTextContent('Segunda linha');
        await user.click(screen.getByRole('button', { name: /tocar a partir daqui/i }));
        expect(screen.queryByRole('dialog', { name: /este verso/i })).toBeNull();
        expect(screen.getByRole('button', { name: /pausa/i })).toBeInTheDocument();
        const row = within(screen.getByRole('region', { name: /letra e tradução/i })).getByText('Second line').closest('[aria-current]');
        expect(row).toHaveAttribute('aria-current', 'true');
    });

    it('a nudge of the finger keeps following the song; a real scroll stops it', async () => {
        const user = userEvent.setup();
        await open(user);
        await user.click(screen.getByText('Second line'));
        await user.click(screen.getByRole('button', { name: /tocar a partir daqui/i }));
        const list = screen.getByRole('region', { name: /letra e tradução/i });

        fireEvent.touchStart(list, { touches: [{ clientY: 300 }] });
        fireEvent.touchMove(list, { touches: [{ clientY: 290 }] });
        expect(screen.queryByRole('button', { name: /voltar ao verso/i })).toBeNull();
        fireEvent.touchMove(list, { touches: [{ clientY: 270 }] });
        expect(screen.getByRole('button', { name: /voltar ao verso/i })).toBeInTheDocument();
    });

    it('Letra and Lado a lado are the same list, not a new one', async () => {
        const user = userEvent.setup();
        await open(user);
        const row = screen.getByText('Second line').closest('.group');
        await user.click(screen.getByRole('tab', { name: /lado a lado/i }));
        expect(screen.getByText('Second line').closest('.group')).toBe(row);
    });

    it('the verse sheet slides away instead of vanishing', async () => {
        const user = userEvent.setup();
        await open(user);
        await user.click(screen.getByText('Second line'));
        const sheet = screen.getByRole('dialog', { name: /este verso/i });
        await user.click(within(sheet).getByRole('button', { name: /^fechar$/i }));
        expect(sheet).toBeInTheDocument();
        expect(sheet).toHaveAttribute('inert');
        await waitFor(() => expect(sheet).not.toBeInTheDocument());
    });

    it('karaoke: one tap on the start button syncs the first line', async () => {
        const user = userEvent.setup();
        await open(user);

        await user.click(screen.getByRole('tab', { name: /karaoke/i }));
        await user.click(screen.getByRole('button', { name: /toca aqui quando começar/i }));
        const karaoke = screen.getByRole('region', { name: /modo karaoke/i });
        expect(karaoke).toHaveTextContent('Primeira linha');

        await user.click(screen.getByRole('button', { name: /está a começar: second line/i }));
        expect(karaoke).toHaveTextContent('Segunda linha');
    });

    it('a line without times opens, but offers no way to start the song there', async () => {
        const user = userEvent.setup();
        await open(user, { ...SONG, synced: false });
        await user.click(screen.getByRole('button', { name: /abrir este verso: first line/i }));
        expect(screen.getByRole('dialog', { name: /este verso/i })).toHaveTextContent('Primeira linha');
        expect(screen.queryByRole('button', { name: /tocar a partir daqui/i })).toBeNull();
        await user.click(screen.getByRole('button', { name: /^fechar$/i }));
        expect(screen.queryByRole('dialog', { name: /este verso/i })).toBeNull();
    });

    it('a line can be shared as a card, with more lines and words in yellow, for the stories or the feed', async () => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = () => null;
        try {
            const user = userEvent.setup();
            await open(user);
            await user.click(screen.getByText('Second line'));
            await user.click(screen.getByRole('button', { name: /partilhar este verso/i }));
            expect(screen.queryByRole('dialog', { name: /^este verso$/i })).toBeNull();
            const share = screen.getByRole('dialog', { name: /partilhar este verso/i });
            expect(screen.getByRole('img', { name: /cartão: second line\. segunda linha/i })).toBeInTheDocument();

            // Add the next line, then mark a word.
            const lines = within(share).getByRole('group', { name: /versos/i });
            await user.click(within(lines).getByRole('button', { name: 'Third line' }));
            expect(screen.getByRole('img', { name: /cartão: second line \/ third line\. segunda linha \/ terceira linha/i })).toBeInTheDocument();
            expect(share).toHaveTextContent('21 de 150 caracteres');
            const word = within(share).getByRole('button', { name: 'Third' });
            expect(word).toHaveAttribute('aria-pressed', 'false');
            await user.click(word);
            expect(word).toHaveAttribute('aria-pressed', 'true');

            // The line before joins too; tapping an end line drops it.
            await user.click(within(lines).getByRole('button', { name: 'First line' }));
            await user.click(within(lines).getByRole('button', { name: 'Third line' }));
            expect(within(lines).getByRole('button', { name: 'First line' })).toHaveAttribute('aria-pressed', 'true');
            expect(within(lines).getByRole('button', { name: 'Second line' })).toHaveAttribute('aria-pressed', 'true');
            expect(within(lines).getByRole('button', { name: 'Third line' })).toHaveAttribute('aria-pressed', 'false');

            expect(screen.getByRole('button', { name: /^stories$/i })).toHaveAttribute('aria-pressed', 'true');
            await user.click(screen.getByRole('button', { name: /^feed$/i }));
            expect(screen.getByRole('button', { name: /^feed$/i })).toHaveAttribute('aria-pressed', 'true');
            expect(localStorage.getItem('sinfonia:share-format')).toBe('feed');
            expect(share).toHaveTextContent(/guardar imagem/i);
            await user.click(within(share).getByRole('button', { name: /^fechar$/i }));
            expect(screen.queryByRole('dialog', { name: /partilhar este verso/i })).toBeNull();
        } finally {
            HTMLCanvasElement.prototype.getContext = getContext;
        }
    });
});

describe('Progressive loading and lyrics-only mode', () => {
    async function pickSong(user) {
        api.searchSongs.mockResolvedValue(CANDIDATES);
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'migos');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
    }

    it('shows the lyrics before the translation and meaning arrive', async () => {
        const user = userEvent.setup();
        mockLyricsFlow(RESULT);
        let finishTranslation;
        api.getTranslation.mockReturnValue(new Promise((resolve) => { finishTranslation = resolve; }));
        api.getMeaning.mockReturnValue(new Promise(() => { }));
        await pickSong(user);

        expect(await screen.findByText(/Mama, just killed a man/i)).toBeInTheDocument();
        expect(screen.getByText(/a traduzir/i)).toBeInTheDocument();
        expect(screen.getByText(/a explicar o significado/i)).toBeInTheDocument();

        finishTranslation({ translation: RESULT.translation });
        expect(await screen.findByText(/Mama, acabei de matar um homem/i)).toBeInTheDocument();
        expect(screen.queryByText(/a traduzir/i)).toBeNull();
    });

    it('lets the user retry a part that failed', async () => {
        const user = userEvent.setup();
        mockLyricsFlow(RESULT);
        api.getMeaning.mockRejectedValueOnce(new Error('Failed to analyze the lyrics. Please try again.'));
        await pickSong(user);

        const alert = await screen.findByRole('alert');
        expect(alert).toHaveTextContent(/não foi possível analisar/i);
        await user.click(screen.getByRole('button', { name: /tentar outra vez/i }));
        expect(await screen.findByText(/A profound song about regret/i)).toBeInTheDocument();
        expect(api.getMeaning).toHaveBeenCalledTimes(2);
    });

    it('says there is no sound and links to Spotify and YouTube for the song', async () => {
        const user = userEvent.setup();
        mockLyricsFlow(RESULT);
        await pickSong(user);
        await screen.findByText(/Mama, just killed a man/i);

        expect(screen.getByText(/só há a letra, sem som/i)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /ouvir no spotify/i })).toHaveAttribute('href', 'https://open.spotify.com/search/Queen%20Bohemian%20Rhapsody');
        expect(screen.getByRole('link', { name: /ouvir no youtube/i })).toHaveAttribute('href', 'https://www.youtube.com/results?search_query=Queen%20Bohemian%20Rhapsody');
        expect(screen.getByRole('button', { name: /seguir a letra sem som/i })).toBeInTheDocument();
    });
});


describe('Playing the song from YouTube', () => {
    let players;
    beforeEach(() => {
        players = [];
        window.YT = {
            PlayerState: { PLAYING: 1 },
            Player: vi.fn(function Player(host, options) {
                this.options = options;
                this.state = 2;
                this.time = 0;
                this.getCurrentTime = () => this.time;
                this.getPlayerState = () => this.state;
                this.seekTo = vi.fn((t) => { this.time = t; });
                this.playVideo = vi.fn(() => { this.state = 1; });
                this.pauseVideo = vi.fn(() => { this.state = 2; });
                this.getDuration = () => 354;
                this.destroy = vi.fn();
                players.push(this);
                options.events?.onReady?.();
            }),
        };
    });
    afterEach(() => { delete window.YT; });

    async function searchAndPick(user) {
        api.searchSongs.mockResolvedValue(CANDIDATES);
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        await screen.findByText(/Mama, just killed a man/i);
    }

    it('search: finds the song on YouTube and plays it in the app', async () => {
        const user = userEvent.setup();
        mockLyricsFlow(RESULT);
        api.getVideo.mockResolvedValue({ video_id: 'TOPIC000001' });
        await searchAndPick(user);

        await waitFor(() => expect(players).toHaveLength(1));
        expect(api.getVideo).toHaveBeenCalledWith('Bohemian Rhapsody', 'Queen', 354);
        expect(players[0].options.videoId).toBe('TOPIC000001');
        expect(screen.queryByText(/só há a letra, sem som/i)).toBeNull();
    });

    it('link: a YouTube link plays that exact video without searching YouTube', async () => {
        const user = userEvent.setup();
        mockLyricsFlow(RESULT);
        api.resolveLink.mockResolvedValue({ ...CANDIDATES, video_id: 'LINKED00001' });
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música ou link/i), 'https://youtu.be/LINKED00001');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));

        await waitFor(() => expect(players).toHaveLength(1));
        expect(players[0].options.videoId).toBe('LINKED00001');
        expect(api.getVideo).not.toHaveBeenCalled();
    });

    it('no video found: keeps the lyrics-only mode with the listen links', async () => {
        const user = userEvent.setup();
        mockLyricsFlow(RESULT);
        await searchAndPick(user);

        await waitFor(() => expect(screen.getByText(/só há a letra, sem som/i)).toBeInTheDocument());
        expect(players).toHaveLength(0);
    });

    it('tapping a line while the video is paused jumps the video there and plays', async () => {
        const user = userEvent.setup();
        mockLyricsFlow(RESULT);
        api.getVideo.mockResolvedValue({ video_id: 'TOPIC000001' });
        await searchAndPick(user);
        await waitFor(() => expect(players).toHaveLength(1));

        await user.click(screen.getByText(/Mama, just killed a man/i));
        await user.click(screen.getByRole('button', { name: /tocar a partir daqui/i }));
        expect(players[0].seekTo).toHaveBeenCalledWith(5, true);
        expect(players[0].playVideo).toHaveBeenCalled();
    });

    it('karaoke starts with one button, and the intro has a way to say the singing began', async () => {
        const user = userEvent.setup();
        mockLyricsFlow(RESULT);
        api.getVideo.mockResolvedValue({ video_id: 'TOPIC000001' });
        await searchAndPick(user);
        await waitFor(() => expect(players).toHaveLength(1));
        await user.click(screen.getByRole('tab', { name: /karaoke/i }));

        expect(screen.queryByRole('button', { name: /toca aqui quando começar/i })).toBeNull();
        await user.click(screen.getByRole('button', { name: /começar o karaoke/i }));
        expect(players[0].seekTo).not.toHaveBeenCalled(); // the intro plays

        // The video is 2 s in and the singing starts now, 3 s before the lyrics say: the shift is negative.
        players[0].time = 2;
        await waitFor(() => expect(screen.getByRole('slider', { name: /posição/i })).toHaveAttribute('aria-valuetext', expect.stringMatching(/^0:02/)));
        await user.click(screen.getByRole('button', { name: /toca aqui quando começar/i }));
        const chip = await screen.findByRole('button', { name: /letra ajustada \+[23](,\d+)? s\. repor/i });
        expect(document.querySelector('.karaoke-word')).not.toBeNull();
        await waitFor(() => expect(screen.queryByRole('button', { name: /toca aqui quando começar/i })).toBeNull());

        await user.click(chip);
        await waitFor(() => expect(screen.queryByRole('button', { name: /repor/i })).toBeNull());
        // Back on the original times the first line has not started yet.
        expect(screen.getByRole('button', { name: /toca aqui quando começar/i })).toBeInTheDocument();
    });

    it('shows how far the lyrics were moved, a quarter of a second at a time', async () => {
        const user = userEvent.setup();
        mockLyricsFlow(RESULT);
        api.getVideo.mockResolvedValue({ video_id: 'TOPIC000001' });
        await searchAndPick(user);
        await waitFor(() => expect(players).toHaveLength(1));

        const later = await screen.findByRole('button', { name: /adiantar a letra/i });
        for (let i = 0; i < 3; i++) await user.click(later);
        expect(screen.getByText('+0,75 s · Repor')).toBeInTheDocument();
        for (let i = 0; i < 5; i++) await user.click(screen.getByRole('button', { name: /atrasar a letra/i }));
        expect(screen.getByText('−0,5 s · Repor')).toBeInTheDocument();
    });

    it('while the thumb is held the bar follows it, and the song moves when it is let go', async () => {
        const user = userEvent.setup();
        mockLyricsFlow(RESULT);
        api.getVideo.mockResolvedValue({ video_id: 'TOPIC000001' });
        await searchAndPick(user);
        await waitFor(() => expect(players).toHaveLength(1));
        const slider = screen.getByRole('slider', { name: /posição na música/i });
        await waitFor(() => expect(slider).not.toBeDisabled());

        fireEvent.pointerDown(slider);
        fireEvent.change(slider, { target: { value: '60' } });
        fireEvent.change(slider, { target: { value: '90.4' } });
        expect(slider).toHaveValue('90.4');
        expect(players[0].seekTo).not.toHaveBeenCalled();
        fireEvent.pointerUp(window);
        expect(players[0].seekTo).toHaveBeenCalledTimes(1);
        expect(players[0].seekTo).toHaveBeenCalledWith(90.4, true);
        expect(slider).toHaveValue('90.4');
    });

    it('keeps the same video when the screen goes from phone to computer width', async () => {
        const user = userEvent.setup();
        const lists = new Set();
        let wide = false;
        window.matchMedia = (query) => {
            const list = {
                get matches() { return wide && query.includes('min-width: 1024px'); },
                addEventListener(_, fn) { lists.add(fn); }, removeEventListener(_, fn) { lists.delete(fn); },
            };
            return list;
        };
        try {
            mockLyricsFlow(RESULT);
            api.getVideo.mockResolvedValue({ video_id: 'TOPIC000001' });
            await searchAndPick(user);
            await waitFor(() => expect(players).toHaveLength(1));
            const host = document.querySelector('[title="A música no YouTube"]');

            wide = true;
            act(() => lists.forEach((fn) => fn()));
            expect(screen.getByRole('complementary', { name: /leitor/i })).toContainElement(host);
            expect(players).toHaveLength(1);
            expect(players[0].destroy).not.toHaveBeenCalled();
        } finally {
            window.matchMedia = () => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } });
        }
    });

    it("uses Sinfonia's own controls with YouTube's hidden and a player at least 200 px high", async () => {
        const user = userEvent.setup();
        mockLyricsFlow(RESULT);
        api.getVideo.mockResolvedValue({ video_id: 'TOPIC000001' });
        await searchAndPick(user);
        await waitFor(() => expect(players).toHaveLength(1));

        expect(players[0].options.playerVars.controls).toBe(0);
        expect(document.querySelector('[title="A música no YouTube"]').parentElement.className).toContain('h-[200px]');
        await user.click(await screen.findByRole('button', { name: /tocar a música/i }));
        expect(players[0].playVideo).toHaveBeenCalled();
        await user.click(await screen.findByRole('button', { name: /pausa/i }));
        expect(players[0].pauseVideo).toHaveBeenCalled();
        const slider = screen.getByRole('slider', { name: /posição na música/i });
        await waitFor(() => expect(slider).not.toBeDisabled());
        fireEvent.change(slider, { target: { value: '60' } });
        expect(players[0].seekTo).toHaveBeenCalledWith(60, true);
    });
});

describe('The player has its own place', () => {
    let players;
    beforeEach(() => {
        players = [];
        window.YT = {
            PlayerState: { PLAYING: 1 },
            Player: vi.fn(function Player(host, options) {
                this.options = options;
                this.getCurrentTime = () => 0;
                this.getPlayerState = () => 2;
                this.seekTo = vi.fn();
                this.playVideo = vi.fn();
                this.pauseVideo = vi.fn();
                this.getDuration = () => 354;
                this.destroy = vi.fn();
                players.push(this);
                options.events?.onReady?.();
            }),
        };
    });
    afterEach(() => {
        delete window.YT;
        window.matchMedia = () => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } });
    });

    async function openSong(user) {
        api.searchSongs.mockResolvedValue(CANDIDATES);
        mockLyricsFlow({ ...RESULT, expressions: [{ line_index: 0, phrase: 'just killed', explanation: 'Acabou de matar.' }] });
        api.getVideo.mockResolvedValue({ video_id: 'TOPIC000001' });
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'queen');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        await waitFor(() => expect(players).toHaveLength(1));
    }

    it('on a phone: the player is a bar after the lyrics, and notes open inside the lyrics', async () => {
        const user = userEvent.setup();
        await openSong(user);
        const lyrics = screen.getByRole('region', { name: /letra e tradução/i });
        const player = screen.getByRole('region', { name: /leitor/i });
        expect(lyrics.compareDocumentPosition(player) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(player).not.toContainElement(lyrics);

        await user.click(screen.getByRole('button', { name: 'just killed' }));
        const note = screen.getByRole('note');
        expect(lyrics).toContainElement(note);
        expect(player).not.toContainElement(note);
    });

    it('on a computer: the player sits in a column beside the lyrics, with the verse panel under it', async () => {
        window.matchMedia = (query) => ({
            matches: query.includes('min-width: 1024px'),
            addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { },
        });
        const user = userEvent.setup();
        await openSong(user);
        const aside = screen.getByRole('complementary', { name: /leitor/i });
        expect(aside).toContainElement(document.querySelector('[title="A música no YouTube"]'));

        await user.click(screen.getByRole('button', { name: /abrir este verso: mama/i }));
        expect(aside).toContainElement(screen.getByRole('dialog', { name: /este verso/i }));
    });
});

describe('Language challenge', () => {
    const LINES = [
        'Intro sounds here tonight', 'I want all of the beef, I am not vegan', 'Call me Baby Hov, I control the rock',
        "I'ma shoot by myself, like a technical foul", 'Started from the bottom with nothing', 'Money coming quickly through the door',
        'Never ever sleeping when the city calls', 'Diamonds dancing brightly on my wrist', 'Everybody watching while the engine roars',
        'Remember every promise that we made',
    ];
    const SONG = {
        ...RESULT,
        title: 'Sum 2 Prove', artist: 'Lil Baby',
        lyrics: LINES.map((text, i) => ({ time: `0:${String(10 + i * 4).padStart(2, '0')}.00`, text })),
        translation: LINES.map((_, i) => ({ time: '', text: `tradução ${i}` })),
        expressions: [
            { line_index: 1, phrase: 'beef', explanation: 'Conflito ou rivalidade.' },
            { line_index: 2, phrase: 'Hov', explanation: 'Alcunha de Jay-Z.' },
            { line_index: 3, phrase: 'technical foul', explanation: 'Falta técnica do basquete.' },
        ],
    };

    afterEach(() => { window.history.replaceState(null, '', '/'); });

    async function answerAll(user) {
        for (let q = 1; q <= 8; q++) {
            await screen.findByText(new RegExp(`${q} de 8`), {}, { timeout: 3000 });
            const choices = () => screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-keyshortcuts') && !b.disabled);
            await user.click(choices()[0]);
            if (screen.queryByText(/Ainda não/)) await user.click(choices()[0]);
        }
    }

    it('plays eight questions, then shows the result, the words and the ways to share', async () => {
        const user = userEvent.setup();
        api.searchSongs.mockResolvedValue(CANDIDATES);
        mockLyricsFlow(SONG);
        render(<App />);
        await user.type(screen.getByLabelText(/nome da música/i), 'lil baby');
        await user.click(screen.getByRole('button', { name: /ver o significado/i }));
        await user.click(await screen.findByRole('button', { name: /bohemian rhapsody/i }));
        await screen.findByText('tradução 1');

        await user.click(screen.getByRole('tab', { name: 'Percebido' }));
        expect(screen.getByText(/São 8 perguntas sobre esta letra/)).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: /fazer o desafio · 8 perguntas/i }));
        await answerAll(user);

        expect(await screen.findByRole('region', { name: 'Resultado' }, { timeout: 3000 })).toHaveTextContent(/de 8/);
        expect(screen.getByRole('region', { name: 'Palavras deste desafio' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Partilhar' })).toBeInTheDocument();
        await user.click(screen.getByText('Mais'));
        expect(screen.getByRole('button', { name: 'Descarregar imagem' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /desafiar um amigo/i })).toBeInTheDocument();
        expect(screen.getByText(/Conquista: Primeiro desafio/)).toBeInTheDocument();
        const saved = JSON.parse(localStorage.getItem('sinfonia:desafio:v1'));
        expect(saved.plays).toHaveLength(1);
    }, 20000);

    it('opens a friend\'s challenge from the link, on the same song, with the score to beat', async () => {
        const { encodeChallenge } = await import('./lib/challenge');
        mockLyricsFlow(SONG);
        const code = encodeChallenge({ trackId: 42, language: 'Portuguese', seed: 5, correct: 7, total: 8, onTime: 2, title: 'Sum 2 Prove', artist: 'Lil Baby' });
        window.history.replaceState(null, '', `/?desafio=${code}`);
        render(<App />);
        expect(await screen.findByText(/Um amigo desafiou-te: fez 7 de 8, 2 na hora/)).toBeInTheDocument();
        expect(api.getLyrics).toHaveBeenCalledWith('42');
        expect(api.getTranslation).toHaveBeenCalledWith('42', 'Portuguese');
        expect(window.location.search).toBe('');
    });

    it('opens a friend\'s challenge from the short /d/{code} link', async () => {
        const { encodeChallenge } = await import('./lib/challenge');
        mockLyricsFlow(SONG);
        const code = encodeChallenge({ trackId: 42, language: 'Portuguese', seed: 5, correct: 7, total: 8, onTime: 2, title: 'Sum 2 Prove', artist: 'Lil Baby' });
        window.history.replaceState(null, '', `/d/${code}`);
        render(<App />);
        expect(await screen.findByText(/Um amigo desafiou-te: fez 7 de 8, 2 na hora/)).toBeInTheDocument();
        expect(window.location.pathname).toBe(`/d/${code}`);
    });

    it('finishes a friend challenge from /d/{code} and shows the Encontro grid', async () => {
        const user = userEvent.setup();
        const { encodeChallenge } = await import('./lib/challenge');
        mockLyricsFlow(SONG);
        const theirs = ['now', 'first', 'missed', 'second', 'first', 'missed', 'first', 'now'];
        const code = encodeChallenge({ trackId: 42, language: 'Portuguese', seed: 5, correct: 6, total: 8, onTime: 2, title: 'Sum 2 Prove', artist: 'Lil Baby', results: theirs });
        window.history.replaceState(null, '', `/d/${code}`);
        render(<App />);
        expect(await screen.findByText(/Um amigo desafiou-te: fez 6 de 8/)).toBeInTheDocument();
        for (let q = 1; q <= 8; q++) {
            await screen.findByText(new RegExp(`· ${q} de 8`), {}, { timeout: 3000 });
            const choices = () => screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-keyshortcuts') && /^\d$/.test(b.getAttribute('aria-keyshortcuts')) && !b.disabled);
            await user.click(choices()[0]);
            if (screen.queryByText(/Ainda não/)) await user.click(choices()[0]);
        }
        expect(await screen.findByRole('region', { name: 'Resultado' }, { timeout: 3000 })).toBeInTheDocument();
        expect(screen.getByText(/Perceberam juntos \d+ de 8/)).toBeInTheDocument();
        expect(screen.getByRole('img', { name: /Perceberam juntos/ })).toBeInTheDocument();
        expect(screen.queryByText(/Bateste|Revanche/)).toBeNull();
    }, 20000);

    it('finishes a friend challenge from the old ?desafio= link and shows the Encontro grid', async () => {
        const user = userEvent.setup();
        const { encodeChallenge } = await import('./lib/challenge');
        mockLyricsFlow(SONG);
        const theirs = ['now', 'first', 'missed', 'second', 'first', 'missed', 'first', 'now'];
        const code = encodeChallenge({ trackId: 42, language: 'Portuguese', seed: 5, correct: 6, total: 8, onTime: 2, title: 'Sum 2 Prove', artist: 'Lil Baby', results: theirs });
        window.history.replaceState(null, '', `/?desafio=${code}`);
        render(<App />);
        expect(await screen.findByText(/Um amigo desafiou-te: fez 6 de 8/)).toBeInTheDocument();
        for (let q = 1; q <= 8; q++) {
            await screen.findByText(new RegExp(`· ${q} de 8`), {}, { timeout: 3000 });
            const choices = () => screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-keyshortcuts') && /^\d$/.test(b.getAttribute('aria-keyshortcuts')) && !b.disabled);
            await user.click(choices()[0]);
            if (screen.queryByText(/Ainda não/)) await user.click(choices()[0]);
        }
        expect(await screen.findByRole('region', { name: 'Resultado' }, { timeout: 3000 })).toBeInTheDocument();
        expect(screen.getByText(/Perceberam juntos \d+ de 8/)).toBeInTheDocument();
        expect(screen.getByRole('img', { name: /Perceberam juntos/ })).toBeInTheDocument();
    }, 20000);

    it('says so when a challenge link is broken', async () => {
        window.history.replaceState(null, '', '/?desafio=broken');
        render(<App />);
        expect(await screen.findByText(/link de desafio não está completo/i)).toBeInTheDocument();
    });
});

describe('Proposal B: saved songs, the song menu and the Caderno', () => {
    const save = async () => {
        const { saveAnalysis } = await import('./lib/history');
        saveAnalysis({ title: 'Bohemian Rhapsody', artist: 'Queen', language: 'Portuguese', data: { ...RESULT, videoId: null } });
    };

    it('opens a saved song on the lyrics, and «Apagar do telemóvel» can be undone for 5 seconds', async () => {
        const user = userEvent.setup();
        await save();
        render(<App />);

        await user.click(screen.getByRole('button', { name: /bohemian rhapsody/i }));
        expect(await screen.findByRole('tab', { name: 'Letra' })).toHaveAttribute('aria-selected', 'true');

        await user.click(screen.getByRole('button', { name: /mais opções da música/i }));
        await user.click(within(screen.getByRole('dialog', { name: /opções da música/i })).getByRole('button', { name: /apagar do telemóvel/i }));

        expect(await screen.findByText(/saiu da lista/i)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /bohemian rhapsody/i })).toBeNull();
        await user.click(screen.getByRole('button', { name: 'Desfazer' }));
        expect(await screen.findByRole('button', { name: /bohemian rhapsody/i })).toBeInTheDocument();
    });

    it('«Percebido» explains the challenge before it starts, and a saved song with no challenge says so', async () => {
        const user = userEvent.setup();
        await save();
        render(<App />);
        expect(screen.getByText(/Queen/)).toBeInTheDocument();
        expect(screen.queryByText(/Ainda sem desafio/)).toBeNull();
        expect(screen.queryByRole('button', { name: /caderno de expressões/i })).toBeNull();

        await user.click(screen.getByRole('button', { name: /bohemian rhapsody/i }));
        await user.click(await screen.findByRole('tab', { name: 'Percebido' }));
        expect(screen.getByText('Sem nível')).toBeInTheDocument();
        expect(screen.getByText('Ainda não fizeste um desafio nesta música.')).toBeInTheDocument();
        expect(screen.getByText(/São 8 perguntas sobre esta letra/)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /fazer o desafio · 8 perguntas/i })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /fazer o desafio · 8 perguntas/i }).closest('.sticky, .fixed')).toBeNull();
    });
});
