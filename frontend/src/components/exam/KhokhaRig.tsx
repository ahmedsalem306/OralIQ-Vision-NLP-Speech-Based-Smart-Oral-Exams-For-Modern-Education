import { useId, type PointerEvent } from "react";
import { cn } from "../../lib/utils";
import type { KhokhaMood } from "../../lib/khokha";

/** A live 2D rig: eyes, pupils, eyelids, brows, mouth, leaves and arms move separately. */
export function KhokhaRig({ mood, speaking = false, className }: { mood: KhokhaMood; speaking?: boolean; className?: string }) {
    const id = useId().replace(/:/g, "");
    const grumpy = mood === "grumpy";
    const concerned = mood === "reminder" || mood === "asking";
    const gaze = (event: PointerEvent<SVGSVGElement>) => {
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.style.setProperty("--khokha-gaze-x", `${Math.max(-5, Math.min(5, (event.clientX - rect.left - rect.width / 2) / rect.width * 12))}px`);
        event.currentTarget.style.setProperty("--khokha-gaze-y", `${Math.max(-3, Math.min(3, (event.clientY - rect.top - rect.height / 2) / rect.height * 8))}px`);
        event.currentTarget.dataset.looking = "pointer";
    };
    return <svg viewBox="0 0 400 440" className={cn("khokha-rig", className)} data-mood={mood}
        data-speaking={speaking ? "true" : "false"} onPointerMove={gaze} onPointerLeave={event => { delete event.currentTarget.dataset.looking; }} aria-hidden="true">
        <defs>
            <radialGradient id={`${id}-peach`} cx="34%" cy="29%" r="80%"><stop stopColor="#ffd0a0" /><stop offset=".43" stopColor="#ff9e77" /><stop offset=".8" stopColor="#f47e65" /><stop offset="1" stopColor="#df6658" /></radialGradient>
            <radialGradient id={`${id}-skin`} cx="35%" cy="20%" r="85%"><stop stopColor="#ffd6ab" /><stop offset="1" stopColor="#eb8d65" /></radialGradient>
            <linearGradient id={`${id}-leaf`} x1="0" x2="1" y1="0" y2="1"><stop stopColor="#b5be77" /><stop offset="1" stopColor="#71834a" /></linearGradient>
            <radialGradient id={`${id}-iris`} cx="33%" cy="25%" r="85%"><stop stopColor="#976445" /><stop offset=".5" stopColor="#543323" /><stop offset="1" stopColor="#2b1a15" /></radialGradient>
            <radialGradient id={`${id}-eye`} cx="40%" cy="35%" r="80%"><stop stopColor="#fffdf4" /><stop offset="1" stopColor="#ead9bb" /></radialGradient>
            <clipPath id={`${id}-mouth`}><ellipse cx="0" cy="3" rx="28" ry="24" /></clipPath>
        </defs>
        <ellipse cx="202" cy="416" rx="99" ry="9" fill="#76503b" opacity=".09" />
        <g className="khokha-body-rig">
            <g fill="#80533c"><ellipse cx="157" cy="395" rx="30" ry="15" transform="rotate(-8 157 395)" /><ellipse cx="245" cy="395" rx="29" ry="15" transform="rotate(9 245 395)" /></g>
            <path d="M197 122C198 88 211 52 226 52C237 51 238 65 229 69C216 72 214 94 215 116Z" fill="#80523d" />
            <g className="khokha-leaves">
                <path d="M204 93C173 20 89 42 65 101C110 114 164 132 204 93Z" fill={`url(#${id}-leaf)`} />
                <path d="M84 99Q139 73 194 91" fill="none" stroke="#d3d9a0" strokeWidth="2.5" opacity=".65" />
                <path d="M218 98C235 66 266 66 284 79C267 100 246 110 218 98Z" fill={`url(#${id}-leaf)`} />
            </g>
            <path d="M199 127C145 91 75 125 58 191C29 293 117 365 199 404C285 356 365 277 342 188C326 126 263 92 211 125C207 129 204 130 199 127Z" fill={`url(#${id}-peach)`} />
            <path d="M203 134C184 155 181 177 184 198" fill="none" stroke="#d95e54" strokeWidth="4" strokeLinecap="round" opacity=".24" />
            <ellipse cx="105" cy="269" rx="28" ry="15" fill="#e76f67" opacity=".22" /><ellipse cx="294" cy="260" rx="23" ry="13" fill="#e76f67" opacity=".2" />
            <g className="khokha-arm khokha-arm--left">
                <path d="M70 277C41 279 41 312 62 325L83 317" fill="none" stroke={`url(#${id}-skin)`} strokeWidth="22" strokeLinecap="round" />
                <path d="M60 307C45 309 42 326 54 333C63 338 83 327 85 316C83 306 75 301 60 307Z" fill="#83573e" />
            </g>
            <g className="khokha-arm khokha-arm--right">
                <path d="M328 262C344 276 359 270 363 250" fill="none" stroke={`url(#${id}-skin)`} strokeWidth="21" strokeLinecap="round" />
                <path d="M354 247C345 235 348 225 355 228L364 240C371 231 379 231 380 239C393 235 397 246 388 255C379 265 361 264 354 247Z" fill="#83573e" />
                <path d="M365 248L380 243M366 253L383 250" stroke="#a3704d" strokeWidth="2" strokeLinecap="round" />
            </g>
            <g className="khokha-brow khokha-brow--left" style={{ transform: grumpy ? "rotate(17deg) translateY(8px)" : concerned ? "rotate(-10deg) translateY(-2px)" : "rotate(-3deg)" }}>
                <path d="M105 174Q129 153 155 165" fill="none" stroke="#71402d" strokeWidth="9" strokeLinecap="round" />
            </g>
            <g className="khokha-brow khokha-brow--right" style={{ transform: grumpy ? "rotate(-17deg) translateY(8px)" : concerned ? "rotate(9deg) translateY(-2px)" : "rotate(4deg)" }}>
                <path d="M232 158Q255 145 280 164" fill="none" stroke="#71402d" strokeWidth="8" strokeLinecap="round" />
            </g>
            <g className="khokha-eye khokha-eye--left">
                <ellipse cx="135" cy="219" rx="42" ry="46" fill={`url(#${id}-eye)`} stroke="#bd7654" strokeWidth="2" transform="rotate(-11 135 219)" />
                <path d="M93 209Q86 212 82 203" fill="none" stroke="#74432e" strokeWidth="4" strokeLinecap="round" />
                <g className="khokha-pupils"><ellipse cx="145" cy="216" rx="25" ry="32" fill={`url(#${id}-iris)`} /><ellipse cx="137" cy="202" rx="8" ry="11" fill="#fff8e9" /><circle cx="155" cy="228" r="3.5" fill="#ffd5a6" opacity=".6" /></g>
            </g>
            <g className="khokha-eye khokha-eye--right">
                <ellipse cx="255" cy="208" rx="35" ry="41" fill={`url(#${id}-eye)`} stroke="#bd7654" strokeWidth="2" transform="rotate(10 255 208)" />
                <path d="M289 197Q295 198 298 190" fill="none" stroke="#74432e" strokeWidth="4" strokeLinecap="round" />
                <g className="khokha-pupils"><ellipse cx="261" cy="207" rx="22" ry="29" fill={`url(#${id}-iris)`} /><ellipse cx="254" cy="194" rx="7" ry="10" fill="#fff8e9" /><circle cx="268" cy="219" r="3" fill="#ffd5a6" opacity=".6" /></g>
            </g>
            <g transform="translate(202 282)">
                <path className="khokha-mouth-closed" d={grumpy ? "M-24 7Q-12-11 0 1Q12-12 24 6" : "M-26-4Q0 22 25-8"} fill="none" stroke="#8b402e" strokeWidth="5" strokeLinecap="round" />
                <g className="khokha-mouth-open"><ellipse cx="0" cy="3" rx="28" ry="24" fill="#6d3029" /><g clipPath={`url(#${id}-mouth)`}><ellipse cx="0" cy="24" rx="23" ry="13" fill="#ee8e88" /><ellipse cx="-4" cy="19" rx="13" ry="4" fill="#f7b0a2" opacity=".7" /></g></g>
            </g>
        </g>
    </svg>;
}
