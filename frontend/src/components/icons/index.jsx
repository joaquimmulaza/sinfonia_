import React, { useId } from 'react'

// Sinfonia's icons. The eight main actions have their own drawing, built from the Encontro shape:
// a 1.75 px stroke, round ends, and the yellow of understanding only where it means "now you get it".
// Everything else comes from Phosphor (regular weight, MIT licence), copied here as paths so no icon
// library ships with the app.

const base = (size, className) => ({
    width: size, height: size, viewBox: '0 0 24 24', 'aria-hidden': true, focusable: 'false', className,
})
const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round' }
const ACCENT = '#FFE45C'
const BUBBLE = 'M3 20V10a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v4a6 6 0 0 1-6 6Z'

export function SearchIcon({ size = 22, className }) {
    return (
        <svg {...base(size, className)}>
            <path {...stroke} d="M15.5 15.5H9.5A5.5 5.5 0 0 1 4 10v-.5A5.5 5.5 0 0 1 9.5 4h.5a5.5 5.5 0 0 1 5.5 5.5Z" />
            <path {...stroke} d="M15.5 15.5 20.5 20.5" />
        </svg>
    )
}

// The play triangle sits 1.5 px right of centre, so it looks centred in a round button.
export function PlayIcon({ size = 22, className }) {
    return (
        <svg {...base(size, className)}>
            <path fill="currentColor" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" d="M8.5 6.3Q8.5 4.6 10 5.4L21 12 10 18.6Q8.5 19.4 8.5 17.7Z" />
        </svg>
    )
}

export function PauseIcon({ size = 22, className }) {
    return (
        <svg {...base(size, className)}>
            <path fill="currentColor" d="M7 19V7.5a1.75 1.75 0 0 1 3.5 0V19Z" />
            <path fill="currentColor" d="M13.5 19V7.5a1.75 1.75 0 0 1 3.5 0V19Z" />
        </svg>
    )
}

export function KaraokeIcon({ size = 22, className, accent = true }) {
    return (
        <svg {...base(size, className)}>
            <path {...stroke} d={BUBBLE} />
            <path {...stroke} stroke={accent ? ACCENT : 'currentColor'} d="M7.5 10.5h9" />
            <path {...stroke} d="M7.5 14.5h5" />
        </svg>
    )
}

export function TranslateIcon({ size = 22, className, accent = true }) {
    const clip = useId()
    const a = 'M2.5 17V9a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v3a5 5 0 0 1-5 5Z'
    const b = 'M21.5 7v8a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5v-3a5 5 0 0 1 5-5Z'
    return (
        <svg {...base(size, className)}>
            <defs><clipPath id={clip}><path d={a} /></clipPath></defs>
            {accent && <path fill={ACCENT} clipPath={`url(#${clip})`} d={b} />}
            <path {...stroke} d={a} />
            <path {...stroke} d={b} />
        </svg>
    )
}

export function ExplainIcon({ size = 22, className, accent = true }) {
    return (
        <svg {...base(size, className)}>
            <path {...stroke} d={BUBBLE} />
            <circle cx="12" cy="8.6" r="1.1" fill={accent ? ACCENT : 'currentColor'} />
            <path {...stroke} d="M12 11.6V16" />
        </svg>
    )
}

export function ShareIcon({ size = 22, className }) {
    return (
        <svg {...base(size, className)}>
            <path {...stroke} d="M12.5 4H9a6 6 0 0 0-6 6v10h10a6 6 0 0 0 6-6v-2.5" />
            <path {...stroke} strokeLinejoin="miter" d="M15 3h6v6" />
            <path {...stroke} d="M21 3l-8.5 8.5" />
        </svg>
    )
}

export function SyncIcon({ size = 22, className, accent = true }) {
    return (
        <svg {...base(size, className)}>
            <path {...stroke} d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
            <path {...stroke} strokeLinejoin="miter" d="M17.5 3.2v3.6h-3.6" />
            <circle cx="12" cy="12" r="1.5" fill={accent ? ACCENT : 'currentColor'} />
        </svg>
    )
}

function Phosphor({ d, size = 22, className }) {
    return (
        <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" focusable="false" className={className}>
            <path d={d} />
        </svg>
    )
}

export const CaretDown = (props) => <Phosphor d="M213.66,101.66l-80,80a8,8,0,0,1-11.32,0l-80-80A8,8,0,0,1,53.66,90.34L128,164.69l74.34-74.35a8,8,0,0,1,11.32,11.32Z" {...props} />
export const CaretRight = (props) => <Phosphor d="M181.66,133.66l-80,80a8,8,0,0,1-11.32-11.32L164.69,128,90.34,53.66a8,8,0,0,1,11.32-11.32l80,80A8,8,0,0,1,181.66,133.66Z" {...props} />
export const DotsThree = (props) => <Phosphor d="M140,128a12,12,0,1,1-12-12A12,12,0,0,1,140,128Zm56-12a12,12,0,1,0,12,12A12,12,0,0,0,196,116ZM60,116a12,12,0,1,0,12,12A12,12,0,0,0,60,116Z" {...props} />
export const CaretLeft = (props) => <Phosphor d="M165.66,202.34a8,8,0,0,1-11.32,11.32l-80-80a8,8,0,0,1,0-11.32l80-80a8,8,0,0,1,11.32,11.32L91.31,128Z" {...props} />
export const Check = (props) => <Phosphor d="M229.66,77.66l-128,128a8,8,0,0,1-11.32,0l-56-56a8,8,0,0,1,11.32-11.32L96,188.69,218.34,66.34a8,8,0,0,1,11.32,11.32Z" {...props} />
export const Close = (props) => <Phosphor d="M205.66,194.34a8,8,0,0,1-11.32,11.32L128,139.31,61.66,205.66a8,8,0,0,1-11.32-11.32L116.69,128,50.34,61.66A8,8,0,0,1,61.66,50.34L128,116.69l66.34-66.35a8,8,0,0,1,11.32,11.32L139.31,128Z" {...props} />
export const LinkIcon = (props) => <Phosphor d="M240,88.23a54.43,54.43,0,0,1-16,37L189.25,160a54.27,54.27,0,0,1-38.63,16h-.05A54.63,54.63,0,0,1,96,119.84a8,8,0,0,1,16,.45A38.62,38.62,0,0,0,150.58,160h0a38.39,38.39,0,0,0,27.31-11.31l34.75-34.75a38.63,38.63,0,0,0-54.63-54.63l-11,11A8,8,0,0,1,135.7,59l11-11A54.65,54.65,0,0,1,224,48,54.86,54.86,0,0,1,240,88.23ZM109,185.66l-11,11A38.41,38.41,0,0,1,70.6,208h0a38.63,38.63,0,0,1-27.29-65.94L78,107.31A38.63,38.63,0,0,1,144,135.71a8,8,0,0,0,16,.45A54.86,54.86,0,0,0,144,96a54.65,54.65,0,0,0-77.27,0L32,130.75A54.62,54.62,0,0,0,70.56,224h0a54.28,54.28,0,0,0,38.64-16l11-11A8,8,0,0,0,109,185.66Z" {...props} />
export const UploadIcon = (props) => <Phosphor d="M224,144v64a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V144a8,8,0,0,1,16,0v56H208V144a8,8,0,0,1,16,0ZM93.66,77.66,120,51.31V144a8,8,0,0,0,16,0V51.31l26.34,26.35a8,8,0,0,0,11.32-11.32l-40-40a8,8,0,0,0-11.32,0l-40,40A8,8,0,0,0,93.66,77.66Z" {...props} />
export const Warning = (props) => <Phosphor d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm-8-80V80a8,8,0,0,1,16,0v56a8,8,0,0,1-16,0Zm20,36a12,12,0,1,1-12-12A12,12,0,0,1,140,172Z" {...props} />
export const WifiSlash = (props) => <Phosphor d="M213.92,210.62a8,8,0,1,1-11.84,10.76l-52-57.15a60,60,0,0,0-57.41,7.24,8,8,0,1,1-9.42-12.93A75.43,75.43,0,0,1,128,144c1.28,0,2.55,0,3.82.1L104.9,114.49A108,108,0,0,0,61,135.31,8,8,0,0,1,49.73,134,8,8,0,0,1,51,122.77a124.27,124.27,0,0,1,41.71-21.66L69.37,75.4a155.43,155.43,0,0,0-40.29,24A8,8,0,0,1,18.92,87,171.87,171.87,0,0,1,58,62.86L42.08,45.38A8,8,0,1,1,53.92,34.62ZM128,192a12,12,0,1,0,12,12A12,12,0,0,0,128,192ZM237.08,87A172.3,172.3,0,0,0,106,49.4a8,8,0,1,0,2,15.87A158.33,158.33,0,0,1,128,64a156.25,156.25,0,0,1,98.92,35.37A8,8,0,0,0,237.08,87ZM195,135.31a8,8,0,0,0,11.24-1.3,8,8,0,0,0-1.3-11.24,124.25,124.25,0,0,0-51.73-24.2A8,8,0,1,0,150,114.24,108.12,108.12,0,0,1,195,135.31Z" {...props} />
export const DownloadIcon = (props) => <Phosphor d="M224,144v64a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V144a8,8,0,0,1,16,0v56H208V144a8,8,0,0,1,16,0Zm-101.66,5.66a8,8,0,0,0,11.32,0l40-40a8,8,0,0,0-11.32-11.32L136,124.69V32a8,8,0,0,0-16,0v92.69L93.66,98.34a8,8,0,0,0-11.32,11.32Z" {...props} />
export const Restart = (props) => <Phosphor d="M224,128a96,96,0,0,1-94.71,96H128A95.38,95.38,0,0,1,62.1,197.8a8,8,0,0,1,11-11.63A80,80,0,1,0,71.43,71.39a3.07,3.07,0,0,1-.26.25L44.59,96H72a8,8,0,0,1,0,16H24a8,8,0,0,1-8-8V56a8,8,0,0,1,16,0V85.8L60.25,60A96,96,0,0,1,224,128Z" {...props} />
export const ExternalIcon = (props) => <Phosphor d="M224,104a8,8,0,0,1-16,0V59.32l-66.33,66.34a8,8,0,0,1-11.32-11.32L196.68,48H152a8,8,0,0,1,0-16h64a8,8,0,0,1,8,8Zm-40,24a8,8,0,0,0-8,8v72H48V80h72a8,8,0,0,0,0-16H48A16,16,0,0,0,32,80V208a16,16,0,0,0,16,16H176a16,16,0,0,0,16-16V136A8,8,0,0,0,184,128Z" {...props} />
export const MusicNote = (props) => <Phosphor d="M210.3,56.34l-80-24A8,8,0,0,0,120,40V148.26A48,48,0,1,0,136,184V98.75l69.7,20.91A8,8,0,0,0,216,112V64A8,8,0,0,0,210.3,56.34ZM88,216a32,32,0,1,1,32-32A32,32,0,0,1,88,216ZM200,101.25l-64-19.2V50.75L200,70Z" {...props} />
export const Question = (props) => <Phosphor d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm16-40a16,16,0,1,1-16-16A16,16,0,0,1,144,176Zm-16-24a8,8,0,0,1-8-8,16,16,0,0,1,16-16,16,16,0,0,0,0-32,16.16,16.16,0,0,0-14.4,8.8,8,8,0,1,1-14.4-7.2A32.13,32.13,0,0,1,128,80a32,32,0,0,1,8,63v1A8,8,0,0,1,128,152Z" {...props} />
export const ClockIcon = (props) => <Phosphor d="M128,24A104,104,0,1,0,232,128,104.11,104.11,0,0,0,128,24Zm0,192a88,88,0,1,1,88-88A88.1,88.1,0,0,1,128,216Zm64-88a8,8,0,0,1-8,8H128a8,8,0,0,1-8-8V72a8,8,0,0,1,16,0v48h48A8,8,0,0,1,192,128Z" {...props} />
export const ShareIos = (props) => <Phosphor d="M216,112v96a16,16,0,0,1-16,16H56a16,16,0,0,1-16-16V112A16,16,0,0,1,56,96H80a8,8,0,0,1,0,16H56v96H200V112H176a8,8,0,0,1,0-16h24A16,16,0,0,1,216,112ZM93.66,69.66,120,43.31V136a8,8,0,0,0,16,0V43.31l26.34,26.35a8,8,0,0,0,11.32-11.32l-40-40a8,8,0,0,0-11.32,0l-40,40A8,8,0,0,0,93.66,69.66Z" {...props} />
export const Trash = (props) => <Phosphor d="M216,48H176V40a24,24,0,0,0-24-24H104A24,24,0,0,0,80,40v8H40a8,8,0,0,0,0,16h8V208a16,16,0,0,0,16,16H192a16,16,0,0,0,16-16V64h8a8,8,0,0,0,0-16ZM96,40a8,8,0,0,1,8-8h48a8,8,0,0,1,8,8v8H96Zm96,168H64V64H192ZM112,104v64a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0Zm48,0v64a8,8,0,0,1-16,0V104a8,8,0,0,1,16,0Z" {...props} />
