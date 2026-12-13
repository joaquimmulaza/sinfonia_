// Load YouTube's IFrame Player API once and resolve with window.YT.
let loading = null

export function loadYouTubeApi() {
    if (typeof window === 'undefined') return Promise.reject(new Error('No window'))
    if (window.YT?.Player) return Promise.resolve(window.YT)
    if (loading) return loading
    loading = new Promise((resolve, reject) => {
        const previous = window.onYouTubeIframeAPIReady
        window.onYouTubeIframeAPIReady = () => {
            previous?.()
            resolve(window.YT)
        }
        const script = document.createElement('script')
        script.src = 'https://www.youtube.com/iframe_api'
        script.async = true
        script.onerror = () => {
            loading = null
            reject(new Error('Could not load the YouTube player'))
        }
        document.head.appendChild(script)
    })
    return loading
}
