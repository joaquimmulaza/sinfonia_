// Friend-challenge copy, in the seven song languages the app already knows. `l` is the language
// name stored in the challenge payload (Portuguese, English, …). Portuguese is the default.

const LANG = {
    Portuguese: 'pt', English: 'en', Spanish: 'es', French: 'fr', German: 'de', Italian: 'it', Japanese: 'ja',
    pt: 'pt', en: 'en', es: 'es', fr: 'fr', de: 'de', it: 'it', ja: 'ja',
}

export const inviteLang = (l) => LANG[l] || 'pt'

const COPY = {
    pt: {
        invite: ({ title, artist, x, n, link }) =>
            `Desafio-te a perceber a letra de «${title}», de ${artist}. Eu percebi ${x} de ${n}. E tu?\nAceita o desafio: ${link}`,
        reply: ({ title, artist, x, n, link, replyTitle }) =>
            `Respondo ao teu desafio de «${replyTitle}» com «${title}», de ${artist}. Eu percebi ${x} de ${n}. E tu?\nAceita o desafio: ${link}`,
        ogTitle: ({ title }) => `Desafiaram-te: percebes «${title}»?`,
        ogReply: ({ title }) => `Responderam ao teu desafio de «${title}»`,
        ogDescription: '8 perguntas sobre a letra. Sem conta.',
        ogAlt: ({ title, artist, x, n }) => `Cartão do desafio de «${title}», de ${artist}: ${x} de ${n}.`,
    },
    en: {
        invite: ({ title, artist, x, n, link }) =>
            `I challenge you to understand the lyrics of «${title}», by ${artist}. I got ${x} of ${n}. And you?\nTake the challenge: ${link}`,
        reply: ({ title, artist, x, n, link, replyTitle }) =>
            `I'm answering your challenge of «${replyTitle}» with «${title}», by ${artist}. I got ${x} of ${n}. And you?\nTake the challenge: ${link}`,
        ogTitle: ({ title }) => `You've been challenged: do you understand «${title}»?`,
        ogReply: ({ title }) => `They answered your challenge of «${title}»`,
        ogDescription: '8 questions about the lyrics. No account.',
        ogAlt: ({ title, artist, x, n }) => `Challenge card for «${title}», by ${artist}: ${x} of ${n}.`,
    },
    es: {
        invite: ({ title, artist, x, n, link }) =>
            `Te desafío a entender la letra de «${title}», de ${artist}. Entendí ${x} de ${n}. ¿Y tú?\nAcepta el desafío: ${link}`,
        reply: ({ title, artist, x, n, link, replyTitle }) =>
            `Respondo a tu desafío de «${replyTitle}» con «${title}», de ${artist}. Entendí ${x} de ${n}. ¿Y tú?\nAcepta el desafío: ${link}`,
        ogTitle: ({ title }) => `Te han desafiado: ¿entiendes «${title}»?`,
        ogReply: ({ title }) => `Respondieron a tu desafío de «${title}»`,
        ogDescription: '8 preguntas sobre la letra. Sin cuenta.',
        ogAlt: ({ title, artist, x, n }) => `Tarjeta del desafío de «${title}», de ${artist}: ${x} de ${n}.`,
    },
    fr: {
        invite: ({ title, artist, x, n, link }) =>
            `Je te défie de comprendre les paroles de « ${title} », de ${artist}. J'en ai compris ${x} sur ${n}. Et toi ?\nRelève le défi : ${link}`,
        reply: ({ title, artist, x, n, link, replyTitle }) =>
            `Je réponds à ton défi de « ${replyTitle} » avec « ${title} », de ${artist}. J'en ai compris ${x} sur ${n}. Et toi ?\nRelève le défi : ${link}`,
        ogTitle: ({ title }) => `On te défie : tu comprends « ${title} » ?`,
        ogReply: ({ title }) => `On a répondu à ton défi de « ${title} »`,
        ogDescription: '8 questions sur les paroles. Sans compte.',
        ogAlt: ({ title, artist, x, n }) => `Carte du défi de « ${title} », de ${artist} : ${x} sur ${n}.`,
    },
    de: {
        invite: ({ title, artist, x, n, link }) =>
            `Ich fordere dich heraus, den Text von «${title}» von ${artist} zu verstehen. Ich habe ${x} von ${n} verstanden. Und du?\nNimm die Herausforderung an: ${link}`,
        reply: ({ title, artist, x, n, link, replyTitle }) =>
            `Ich antworte auf deine Herausforderung zu «${replyTitle}» mit «${title}» von ${artist}. Ich habe ${x} von ${n} verstanden. Und du?\nNimm die Herausforderung an: ${link}`,
        ogTitle: ({ title }) => `Du wurdest herausgefordert: Verstehst du «${title}»?`,
        ogReply: ({ title }) => `Jemand hat deine Herausforderung zu «${title}» beantwortet`,
        ogDescription: '8 Fragen zum Songtext. Ohne Konto.',
        ogAlt: ({ title, artist, x, n }) => `Herausforderungskarte zu «${title}» von ${artist}: ${x} von ${n}.`,
    },
    it: {
        invite: ({ title, artist, x, n, link }) =>
            `Ti sfido a capire il testo di «${title}», di ${artist}. Ne ho capite ${x} su ${n}. E tu?\nAccetta la sfida: ${link}`,
        reply: ({ title, artist, x, n, link, replyTitle }) =>
            `Rispondo alla tua sfida di «${replyTitle}» con «${title}», di ${artist}. Ne ho capite ${x} su ${n}. E tu?\nAccetta la sfida: ${link}`,
        ogTitle: ({ title }) => `Ti hanno sfidato: capisci «${title}»?`,
        ogReply: ({ title }) => `Hanno risposto alla tua sfida di «${title}»`,
        ogDescription: '8 domande sul testo. Senza account.',
        ogAlt: ({ title, artist, x, n }) => `Scheda della sfida di «${title}», di ${artist}: ${x} di ${n}.`,
    },
    ja: {
        invite: ({ title, artist, x, n, link }) =>
            `「${title}」（${artist}）の歌詞がわかるか挑戦するよ。${n}問中${x}問わかった。あなたは？\n挑戦を受ける: ${link}`,
        reply: ({ title, artist, x, n, link, replyTitle }) =>
            `「${replyTitle}」への挑戦に、「${title}」（${artist}）で返すよ。${n}問中${x}問わかった。あなたは？\n挑戦を受ける: ${link}`,
        ogTitle: ({ title }) => `挑戦状：「${title}」わかる？`,
        ogReply: ({ title }) => `「${title}」の挑戦に返事が来たよ`,
        ogDescription: '歌詞についての8問。アカウント不要。',
        ogAlt: ({ title, artist, x, n }) => `「${title}」（${artist}）の挑戦カード: ${n}問中${x}問。`,
    },
}

const pack = (l) => COPY[inviteLang(l)] || COPY.pt

export function inviteMessage({ language, title, artist, correct, total, link, replyTo }) {
    const song = title || ''
    const who = artist || ''
    const x = correct ?? 0
    const n = total ?? 8
    const copy = pack(language)
    const payload = { title: song, artist: who, x, n, link: link || '', replyTitle: replyTo?.title || '' }
    return replyTo?.title ? copy.reply(payload) : copy.invite(payload)
}

export function ogCopy(challenge) {
    const copy = pack(challenge?.language)
    const title = challenge?.title || ''
    const artist = challenge?.artist || ''
    const x = challenge?.correct ?? 0
    const n = challenge?.total ?? 8
    const reply = Boolean(challenge?.replyTo?.title)
    return {
        title: reply ? copy.ogReply({ title }) : copy.ogTitle({ title }),
        description: copy.ogDescription,
        alt: copy.ogAlt({ title, artist, x, n }),
        lang: inviteLang(challenge?.language),
    }
}
