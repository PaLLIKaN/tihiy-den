import { useId } from 'react'

export function Logo() {
  return (
    <svg viewBox="0 0 48 48" width="46" height="46" fill="none" aria-hidden="true">
      <circle cx="24" cy="24" r="23" fill="var(--primary)" />
      <circle cx="24" cy="16.5" r="5.6" fill="#f3d9a1" />
      <path d="M8 21Q22 21 24 36Q10 36 8 21M40 21Q26 21 24 36Q38 36 40 21" fill="white" />
      <path
        d="M14 26Q22 31 24 37Q26 31 34 26"
        stroke="var(--primary)"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  )
}
// Build the distant tree line once. The silhouette is deterministic across renders.
function ridge(cx: number, cy: number, end: number, height: number, seed: number) {
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  let path = ''
  for (let i = cx; i <= end; i += 1 + rand() * 2.5) {
    const h = height * (0.1 + rand() ** 2)
    const y = cy - (i - cx) * 0.14 + Math.sin(i / 37) * 4 + Math.sin(i / 14) * 2
    path +=
      'M' +
      (i - h * 0.26).toFixed(1) +
      ' ' +
      y.toFixed(1) +
      'l' +
      (h * 0.26).toFixed(1) +
      ' -' +
      h.toFixed(1) +
      ' ' +
      (h * 0.26).toFixed(1) +
      ' ' +
      h.toFixed(1) +
      'v22h-' +
      (h * 0.52 + 4).toFixed(1) +
      'Z'
  }
  return path
}
const forest = ridge(393, 135, 785, 14, 9)
const trees = ridge(540, 148, 785, 24, 16)
function fir() {
  let path = 'M0 0'
  for (let i = 1; i <= 21; i++) {
    const x = (i * 0.84 * (1 + Math.sin(i * 9) * 0.14)).toFixed(1),
      y = i * 4
    path += 'L' + x + ' ' + y + 'l-' + (i * 0.36).toFixed(1) + ' -1 1 1 -' + (i * 0.39).toFixed(1) + ' -2'
  }
  return path + 'L1 81 1 100H-1V0Z'
}
const pine = fir()
export function Landscape() {
  const p = 'l' + useId().replaceAll(':', '')
  return (
    <svg className="landscape" viewBox="0 0 770 170" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={p + 'sky'} x2=".15" y2="1">
          <stop stopColor="#dce8df" />
          <stop offset=".46" stopColor="#faebd0" />
          <stop offset=".81" stopColor="#f9f2da" />
          <stop offset="1" stopColor="#bacebd" />
        </linearGradient>
        <linearGradient id={p + 'mist'} x2="0" y2="1">
          <stop stopColor="#97b1a6" />
          <stop offset="1" stopColor="#e2e8d6" />
        </linearGradient>
        <linearGradient id={p + 'hill'} x2="0" y2="1">
          <stop stopColor="#749989" />
          <stop offset="1" stopColor="#b0c5ae" />
        </linearGradient>
        <radialGradient id={p + 'glow'}>
          <stop stopColor="#fffcda" />
          <stop offset="1" stopColor="#fff5c3" stopOpacity="0" />
        </radialGradient>
        <g id={p + 'tree'}>
          <path d={pine} />
          <path d={pine} transform="scale(-1 1)" />
        </g>
      </defs>
      <path d="M0 0H770V170H0Z" fill={'url(#' + p + 'sky)'} />
      <circle cx="511" cy="66" r="93" fill={'url(#' + p + 'glow)'} />
      <circle cx="511" cy="66" r="32" fill="#f2bc78" />
      <path
        d="M448 60q20 -2 39 1t55 1q-29 3-94-2M521 45q19-3 72-1t59 0q-80 5-131 1M555 63q34-4 127-1Z"
        fill="#fffbed"
        opacity=".65"
      />
      <path
        fill="#d9d9c0"
        d="M152 95L314 45 336 50 364 42 398 62 418 58 425 61 455 55 516 80 547 64 556 65 583 54 612 50 646 37 663 39 731 14 770 22V120H152Z"
      />
      <path
        fill={'url(#' + p + 'mist)'}
        d="M279 98L356 65 387 53 416 59 469 78 500 81 525 91 568 76 596 70 654 41 678 45 733 29 770 27V125H279Z"
      />
      <path
        fill={'url(#' + p + 'hill)'}
        d="M0 55Q244 30 314 61T418 88Q437 85 461 96L514 112Q391 119 365 129L0 125ZM466 121L536 97 600 90Q665 73 704 42L770 26V121Z"
      />
      <path d="M0 118Q149 108 385 112T770 115V170H0Z" fill="#b9cfc1" />
      <path d="M180 119Q367 109 629 118L561 120 686 125 379 125 467 122Z" fill="#f7eed0" />
      <path d="M0 59Q274 55 311 72T391 97L456 115 320 117 0 110Z" fill="#81a492" />
      <g fill="#608b7a">
        <path d={forest} />
        <path d="M369 136L691 98 770 68V143H413Z" />
      </g>
      <path d="M0 119L339 122 421 133 564 139 770 143V170H0Z" fill="#9ebfb3" />
      <path
        d="M385 137L442 136 497 138 580 137 700 145 510 142ZM432 147L573 146L509 149ZM361 153L475 154 448 156Z"
        fill="#dbe1c8"
      />
      <g fill="#427765">
        <path d={trees} />
        <path d="M520 149Q591 143 668 118L770 96V170H630Z" />
      </g>
      <g fill="#28594e">
        {[
          [532, 22],
          [572, 32],
          [601, 28],
          [627, 47],
          [646, 57],
          [674, 75],
          [690, 64],
          [711, 113],
          [729, 95],
          [750, 145],
          [765, 103],
        ].map(([x, h]) => (
          <use
            key={x}
            href={'#' + p + 'tree'}
            transform={'translate(' + x + ' ' + (155 - h + (x % 5)) + ') scale(' + h / 100 + ')'}
          />
        ))}
        <path d="M446 170Q533 147 611 151T770 119V170Z" />
      </g>
      <path d="M530 170Q615 156 678 153T770 142V170Z" fill="#214d41" />
      <g fill="none" stroke="#455f52" strokeWidth="1.6" strokeLinecap="round">
        <path d="M417 34q5 0 8 4 2-6 10-7M393 25q4-1 7 3 1-4 7-5M448 21q4-1 6 2 2-4 6-4" />
      </g>
    </svg>
  )
}
export function StillLife() {
  return (
    <svg width="162" height="116" viewBox="0 0 200 140" aria-hidden="true">
      <ellipse cx="104" cy="125" rx="83" ry="6" fill="#dce5da" />
      <g stroke="#67917a" strokeWidth="1.7" fill="none">
        <path d="M143 113Q133 58 171 17M142 109Q130 62 118 46M149 95Q158 67 183 60" />
      </g>
      <path
        d="M151 52Q146 22 174 13Q172 41 151 52M144 74Q149 49 184 45Q170 70 144 74M139 92Q122 80 119 60Q136 67 139 92"
        fill="#80a38a"
      />
      <path
        d="M144 67Q123 48 132 28Q147 39 144 67M155 92Q166 63 191 70Q178 92 155 92M134 62Q105 59 104 35Q129 38 134 62"
        fill="#b1c6a9"
      />
      <path d="M57 92H159Q175 107 159 123H57Z" fill="#46745f" />
      <path d="M73 97H158Q152 108 158 118H73Z" fill="#ffefcd" />
      <path d="M67 76H161L159 94H66Q55 84 67 76" fill="#d79c5b" />
      <path d="M71 80H159V90H71Q61 85 71 80" fill="#fff5d9" />
      <path d="M143 80V98L138 93L133 98V80" fill="#b86345" />
      <path d="M44 76Q16 68 19 88T48 105" strokeWidth="7" stroke="#8aa995" fill="none" />
      <path d="M32 68H101Q100 124 73 124H57Q32 119 32 68" fill="#92b39b" />
      <path d="M40 72Q43 107 61 121Q33 115 32 72" fill="#749a82" />
      <ellipse cx="66.5" cy="68" rx="34.5" ry="6" fill="#d9e3ca" />
      <ellipse cx="66.5" cy="69" rx="29" ry="4" fill="#986344" />
      <path
        d="M62 54C75 40 49 38 64 21M76 53C91 41 68 39 81 30"
        stroke="#c8d6c5"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M56 99Q55 88 67 97Q78 88 77 99Q76 105 67 110Q58 105 56 99" fill="#f4f4e3" />
    </svg>
  )
}
