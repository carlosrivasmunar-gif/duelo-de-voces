// Canciones de demostración: melodías tradicionales / de dominio público.
// Formato: cada línea es una lista de [texto, nota, duración en pulsos, dorada?]
// Las notas usan nombres tipo "F4", "Bb4", "C5". El acompañamiento se sintetiza en el navegador.
window.DEMO_SONGS = [
  {
    id: 'cumple',
    title: 'Cumpleaños feliz',
    artist: 'Tradicional',
    bpm: 96,
    lead: 4, // pulsos de cuenta atrás antes de la primera nota
    lines: [
      [['Cum', 'C4', .75], ['ple', 'C4', .25], ['a', 'D4', 1], ['ños ', 'C4', 1], ['fe', 'F4', 1], ['liz', 'E4', 2, 1]],
      [['Cum', 'C4', .75], ['ple', 'C4', .25], ['a', 'D4', 1], ['ños ', 'C4', 1], ['fe', 'G4', 1], ['liz', 'F4', 2, 1]],
      [['te ', 'C4', .75], ['de', 'C4', .25], ['se', 'C5', 1], ['a', 'A4', 1], ['mos ', 'F4', 1], ['to', 'E4', 1], ['dos', 'D4', 2, 1]],
      [['cum', 'Bb4', .75], ['ple', 'Bb4', .25], ['a', 'A4', 1], ['ños ', 'F4', 1], ['fe', 'G4', 1], ['liz', 'F4', 3, 1]],
    ],
    // [pulso, acorde]
    chords: [[0, 'F'], [1, 'F'], [4, 'C7'], [7, 'C7'], [10, 'F'], [13, 'F7'], [16, 'Bb'], [19, 'Bb'], [20, 'F'], [22, 'C7'], [23, 'F']],
    meter: 3,
  },
  {
    id: 'martinillo',
    title: 'Martinillo',
    artist: 'Tradicional',
    bpm: 108,
    lead: 4,
    lines: (() => {
      const a = [['Mar', 'F4', 1], ['ti', 'G4', 1], ['ni', 'A4', 1], ['llo, ', 'F4', 1], ['Mar', 'F4', 1], ['ti', 'G4', 1], ['ni', 'A4', 1], ['llo', 'F4', 1]];
      const b = [['¿dón', 'A4', 1], ['de es', 'Bb4', 1], ['tás? ', 'C5', 2, 1], ['¿dón', 'A4', 1], ['de es', 'Bb4', 1], ['tás?', 'C5', 2, 1]];
      const c = [['To', 'C5', .5], ['ca ', 'D5', .5], ['la ', 'C5', .5], ['cam', 'Bb4', .5], ['pa', 'A4', 1], ['na, ', 'F4', 1], ['to', 'C5', .5], ['ca ', 'D5', .5], ['la ', 'C5', .5], ['cam', 'Bb4', .5], ['pa', 'A4', 1], ['na', 'F4', 1]];
      const d = [['din, ', 'F4', 1], ['don, ', 'C4', 1], ['dan, ', 'F4', 2, 1], ['din, ', 'F4', 1], ['don, ', 'C4', 1], ['dan', 'F4', 2, 1]];
      return [a, b, c, d, a, b, c, d];
    })(),
    chords: (() => { const r = []; for (let i = 0; i < 64; i += 2) r.push([i, (i % 8 === 6) ? 'C7' : 'F']); return r; })(),
    meter: 4,
  },
  {
    id: 'estrellita',
    title: 'Estrellita',
    artist: 'Tradicional',
    bpm: 100,
    lead: 4,
    lines: [
      [['Es', 'C4', 1], ['tre', 'C4', 1], ['lli', 'G4', 1], ['ta, ', 'G4', 1], ['¿dón', 'A4', 1], ['de es', 'A4', 1], ['tás?', 'G4', 2, 1]],
      [['Me ', 'F4', 1], ['pre', 'F4', 1], ['gun', 'E4', 1], ['to ', 'E4', 1], ['quién ', 'D4', 1], ['se', 'D4', 1], ['rás', 'C4', 2, 1]],
      [['En ', 'G4', 1], ['el ', 'G4', 1], ['cie', 'F4', 1], ['lo ', 'F4', 1], ['bri', 'E4', 1], ['lla', 'E4', 1], ['rás', 'D4', 2, 1]],
      [['un ', 'G4', 1], ['dia', 'G4', 1], ['man', 'F4', 1], ['te ', 'F4', 1], ['de ', 'E4', 1], ['cris', 'E4', 1], ['tal', 'D4', 2, 1]],
      [['Es', 'C4', 1], ['tre', 'C4', 1], ['lli', 'G4', 1], ['ta, ', 'G4', 1], ['¿dón', 'A4', 1], ['de es', 'A4', 1], ['tás?', 'G4', 2, 1]],
      [['Me ', 'F4', 1], ['pre', 'F4', 1], ['gun', 'E4', 1], ['to ', 'E4', 1], ['quién ', 'D4', 1], ['se', 'D4', 1], ['rás', 'C4', 2, 1]],
    ],
    chords: (() => {
      const pat = [['C', 'C', 'F', 'C'], ['F', 'C', 'G7', 'C'], ['C', 'F', 'C', 'G7'], ['C', 'F', 'C', 'G7'], ['C', 'C', 'F', 'C'], ['F', 'C', 'G7', 'C']];
      const r = []; pat.forEach((bar, i) => bar.forEach((c, j) => r.push([i * 8 + j * 2, c]))); return r;
    })(),
    meter: 4,
  },
];
