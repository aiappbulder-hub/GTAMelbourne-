// Lip sync: the words of a line turned into a timed series of mouth shapes, fitted to the voice that says them.
//
//   text -> words -> speech sounds (a list of irregular words, then letter-to-sound rules: digraphs, silent e, endings)
//        -> each sound with a natural length, a stress and a mouth target (JAW open, WIDE / ROUND, lips CLOSED for p b m, the
//           lower lip TUCKED under the teeth for f v, the lips LIFTED off the teeth for s sh ch, the TONGUE up for t d n l th)
//        -> fitted to the sound: a recording's loudness and hiss are measured and the sounds laid over them in order (a segmental
//           Viterbi alignment: vowels want loud frames, s and sh hissing ones, p t k quiet ones, pauses silence); the browser's own
//           speech is followed by its word `boundary` events where they come, and by an estimated rate where they don't
//        -> sampled at a moment, neighbouring sounds blended (dominance functions, after Cohen & Massaro 1993: an s hardly minds
//           the lips and takes the shape of the vowel next to it, a p always shuts them)
// No three.js, no DOM: tools/melbourne/test-lipsync.cjs runs it in node.

// ---------------------------------------------------------------------------------------------------------------------------
// Sounds. [length ms, jaw, round (+) / wide (-), lift, tongue, the pull each has on the jaw and on the lips' width (0..1), kind]
// kind: v vowel, s stop, f hissing, n nasal or liquid, h breath
const P = {
  AA: [125, 0.86, 0.05, 0, 0, 1, 0.6, 'v'], AE: [120, 0.74, -0.42, 0.1, 0, 1, 0.7, 'v'], AH: [85, 0.5, 0, 0, 0, 0.8, 0.35, 'v'], AX: [50, 0.32, 0, 0, 0, 0.5, 0.2, 'v'],
  AO: [130, 0.62, 0.62, 0, 0, 1, 0.9, 'v'], EH: [95, 0.55, -0.4, 0.05, 0, 0.9, 0.7, 'v'], ER: [120, 0.34, 0.3, 0, 0.2, 0.8, 0.6, 'v'],
  IH: [70, 0.32, -0.42, 0.05, 0, 0.7, 0.6, 'v'], IY: [105, 0.2, -0.95, 0.1, 0, 0.8, 1, 'v'], UH: [75, 0.32, 0.6, 0, 0, 0.7, 0.8, 'v'], UW: [110, 0.2, 1, 0, 0, 0.9, 1, 'v'],
  // (diphthongs glide from one to the next: split when the line is built)
  AY: ['AA', 'IY'], AW: ['AE', 'UW'], EY: ['EH', 'IY'], OW: ['AO', 'UW'], OY: ['AO', 'IY'],
  P: [70, 0.06, 0, 0, 0, 0.9, 0.1, 's'], B: [62, 0.07, 0, 0, 0, 0.9, 0.1, 's'], M: [66, 0.08, 0, 0, 0, 0.9, 0.1, 'n'],
  F: [90, 0.12, -0.1, 0.15, 0, 0.9, 0.35, 'f'], V: [60, 0.12, -0.1, 0.12, 0, 0.9, 0.35, 'n'],
  TH: [80, 0.2, -0.1, 0.05, 1, 0.8, 0.2, 'f'], DH: [40, 0.2, -0.1, 0.05, 0.9, 0.7, 0.2, 'n'],
  T: [55, 0.15, -0.1, 0.1, 0.7, 0.75, 0.12, 's'], D: [48, 0.16, -0.1, 0.08, 0.7, 0.7, 0.12, 's'], N: [58, 0.17, -0.08, 0.05, 0.7, 0.7, 0.12, 'n'], L: [58, 0.26, -0.05, 0, 0.8, 0.6, 0.15, 'n'],
  S: [95, 0.07, -0.35, 0.3, 0.3, 1, 0.4, 'f'], Z: [75, 0.08, -0.35, 0.28, 0.3, 1, 0.4, 'f'],
  SH: [100, 0.1, 0.62, 0.35, 0.1, 0.95, 0.8, 'f'], ZH: [70, 0.1, 0.6, 0.3, 0.1, 0.95, 0.8, 'f'], CH: [90, 0.1, 0.6, 0.32, 0.3, 0.95, 0.75, 'f'], JH: [70, 0.11, 0.55, 0.28, 0.3, 0.9, 0.7, 'f'],
  K: [68, 0.24, 0, 0, 0, 0.5, 0.05, 's'], G: [55, 0.24, 0, 0, 0, 0.5, 0.05, 's'], NG: [70, 0.24, 0, 0, 0, 0.5, 0.05, 'n'],
  R: [55, 0.22, 0.42, 0, 0.2, 0.6, 0.5, 'n'], W: [60, 0.1, 1, 0, 0, 0.85, 1, 'n'], Y: [45, 0.18, -0.7, 0, 0.2, 0.7, 0.8, 'n'], HH: [45, 0.3, 0, 0, 0, 0.15, 0.02, 'h'],
  _: [0, 0, 0, 0, 0, 1, 0.5, '_']
};
const CLOSED = new Set(['P', 'B', 'M']), TUCKED = new Set(['F', 'V']);
const VOWEL = new Set(['AA', 'AE', 'AH', 'AX', 'AO', 'EH', 'ER', 'IH', 'IY', 'UH', 'UW', 'AY', 'AW', 'EY', 'OW', 'OY']);

// Words the rules would get wrong, said the Australian way (no r after a vowel; "dance" with AA)
const W = {};
for (const row of `a AX|the DH AX|to T UW|of AX V|and AE N D|i AY|you Y UW|your Y AO|yours Y AO Z|you're Y AO|is IH Z|was W AO Z|are AA|were W ER|be B IY|been B IY N|he HH IY|she SH IY|we W IY|me M IY|they DH EY|them DH EH M|their DH EH AX|there DH EH AX|they're DH EH AX|there's DH EH AX Z|where W EH AX|where's W EH AX Z|what W AO T|what's W AO T S|who HH UW|who's HH UW Z|whose HH UW Z|why W AY|how HH AW|do D UW|does D AH Z|doing D UW IH NG|done D AH N|don't D OW N T|won't W OW N T|can't K AA N T|isn't IH Z AX N T|didn't D IH D AX N T|doesn't D AH Z AX N T|wasn't W AO Z AX N T|wouldn't W UH D AX N T|couldn't K UH D AX N T|shouldn't SH UH D AX N T|haven't HH AE V AX N T|aren't AA N T|ain't EY N T|
i'm AY M|i'll AY L|i've AY V|i'd AY D|it's IH T S|that's DH AE T S|let's L EH T S|we're W IY AX|we'll W IY L|we've W IY V|you'll Y UW L|you've Y UW V|he's HH IY Z|she's SH IY Z|he'll HH IY L|they'll DH EY L|they've DH EY V|g'day G AX D EY|
have HH AE V|has HH AE Z|had HH AE D|having HH AE V IH NG|give G IH V|gives G IH V Z|live L IH V|lives L IH V Z|living L IH V IH NG|love L AH V|loved L AH V D|above AX B AH V|come K AH M|comes K AH M Z|coming K AH M IH NG|some S AH M|someone S AH M W AH N|something S AH M TH IH NG|sometimes S AH M T AY M Z|none N AH N|one W AH N|ones W AH N Z|once W AH N S|two T UW|four F AO|eight EY T|only OW N L IY|other AH DH AX|another AX N AH DH AX|mother M AH DH AX|brother B R AH DH AX|money M AH N IY|month M AH N TH|son S AH N|won W AH N|front F R AH N T|monday M AH N D EY|
said S EH D|says S EH Z|say S EY|again AX G EH N|against AX G EH N S T|any EH N IY|anything EH N IY TH IH NG|anyone EH N IY W AH N|anyway EH N IY W EY|many M EH N IY|every EH V R IY|everything EH V R IY TH IH NG|everyone EH V R IY W AH N|everybody EH V R IY B AO D IY|very V EH R IY|people P IY P AX L|could K UH D|would W UH D|should SH UH D|good G UH D|put P UH T|pull P UH L|push P UH SH|full F UH L|bush B UH SH|look L UH K|looks L UH K S|looking L UH K IH NG|looked L UH K T|took T UH K|book B UH K|cook K UH K|foot F UH T|wood W UH D|woman W UH M AX N|women W IH M AX N|blood B L AH D|flood F L AH D|
know N OW|knows N OW Z|known N OW N|knew N Y UW|now N AW|down D AW N|town T AW N|brown B R AW N|how's HH AW Z|show SH OW|own OW N|owns OW N Z|owner OW N AX|low L OW|slow S L OW|follow F AO L OW|tomorrow T AX M AO R OW|window W IH N D OW|yellow Y EH L OW|throw TH R OW|throws TH R OW Z|thrown TH R OW N|grow G R OW|blow B L OW|blown B L OW N|though DH OW|through TH R UW|thought TH AO T|bought B AO T|brought B R AO T|caught K AO T|taught T AO T|enough AX N AH F|rough R AH F|tough T AH F|cough K AO F|laugh L AA F|night N AY T|right R AY T|might M AY T|
here HH IY AX|here's HH IY AX Z|hear HH IY AX|heard HH ER D|heart HH AA T|year Y IY AX|years Y IY AX Z|near N IY AX|fear F IY AX|beer B IY AX|bear B EH AX|wear W EH AX|tear T EH AX|door D AO|floor F L AO|poor P AO|more M AO|before B AX F AO|sure SH AO|for F AO|or AO|war W AO|warm W AO M|word W ER D|words W ER D Z|work W ER K|works W ER K S|working W ER K IH NG|worked W ER K T|world W ER L D|worth W ER TH|worse W ER S|worst W ER S T|worry W AH R IY|sorry S AO R IY|hour AW AX|hours AW AX Z|our AW AX|power P AW AX|flower F L AW AX|fire F AY AX|tired T AY AX D|wire W AY AX|
boss B AO S|off AO F|on AO N|gone G AO N|want W AO N T|wants W AO N T S|wanted W AO N T IH D|wanna W AO N AX|gonna G AX N AX|gotta G AO T AX|watch W AO CH|watching W AO CH IH NG|water W AO T AX|swan S W AO N|because B IH K AO Z|all AO L|call K AO L|called K AO L D|talk T AO K|talking T AO K IH NG|walk W AO K|walking W AO K IH NG|half HH AA F|calm K AA M|salt S AO L T|always AO L W EY Z|also AO L S OW|almost AO L M OW S T|already AO L R EH D IY|
mate M EY T|mates M EY T S|yeah Y EH AX|yep Y EH P|yes Y EH S|nah N AA|nope N OW P|no N OW|so S OW|go G OW|goes G OW Z|going G OW IH NG|oi OY|oh OW|ah AA|aw AO|hey HH EY|ha HH AA|haha HH AA HH AA|um AH M|uh AH|hmm HH M|mm M M|arvo AA V OW|servo S ER V OW|ute Y UW T|cop K AO P|cops K AO P S|bloke B L OW K|vape V EY P|vapes V EY P S|vaping V EY P IH NG|ok OW K EY|okay OW K EY|please P L IY Z|police P AX L IY S|
eye AY|eyes AY Z|buy B AY|bye B AY|guy G AY|guys G AY Z|die D AY|dies D AY Z|died D AY D|lie L AY|tie T AY|friend F R EH N D|friends F R EH N D Z|dead D EH D|head HH EH D|heads HH EH D Z|bread B R EH D|ready R EH D IY|read R IY D|instead IH N S T EH D|heavy HH EH V IY|weather W EH DH AX|leather L EH DH AX|breath B R EH TH|breakfast B R EH K F AX S T|great G R EY T|break B R EY K|steak S T EY K|idea AY D IY AX|real R IY L|really R IY L IY|area EH AX R IY AX|
minute M IH N AX T|minutes M IH N AX T S|busy B IH Z IY|business B IH Z N AX S|build B IH L D|building B IH L D IH NG|fruit F R UW T|juice JH UW S|suit S UW T|shoe SH UW|shoes SH UW Z|lose L UW Z|move M UW V|moved M UW V D|prove P R UW V|whole HH OW L|wrong R AO NG|write R AY T|listen L IH S AX N|often AO F AX N|castle K AA S AX L|island AY L AX N D|answer AA N S AX|sign S AY N|half-hour HH AA F AW AX|
aunt AA N T|dance D AA N S|chance CH AA N S|last L AA S T|past P AA S T|fast F AA S T|ask AA S K|asked AA S K T|after AA F T AX|afternoon AA F T AX N UW N|class K L AA S|glass G L AA S|grass G R AA S|pass P AA S|path P AA TH|bath B AA TH|father F AA DH AX|rather R AA DH AX|car K AA|cars K AA Z|job JH AO B|
moving M UW V IH NG|movie M UW V IY|nothing N AH TH IH NG|happen HH AE P AX N|happened HH AE P AX N D|beautiful B Y UW T IH F AX L|neighbour N EY B AX|neighbours N EY B AX Z|fryer F R AY AX|bus B AH S|question K W EH S CH AX N|family F AE M L IY|melbourne M EH L B AX N|weapon W EH P AX N|weapons W EH P AX N Z|touch T AH CH|river R IH V AX|somebody S AH M B AO D IY|nobody N OW B AO D IY|nowhere N OW W EH AX|somewhere S AH M W EH AX|everywhere EH V R IY W EH AX|warehouse W EH AX HH AW S|wharf W AO F|photograph F OW T AX G R AA F|vehicle V IY AX K AX L|tuesday CH UW Z D EY|friday F R AY D EY|being B IY IH NG|dying D AY IH NG|lying L AY IH NG|trying T R AY IH NG|crying K R AY IH NG|carry K AE R IY|worries W AH R IY Z|worried W AH R IY D|nicely N AY S L IY|bloody B L AH D IY|footy F UH T IY|doughnut D OW N AH T|anymore EH N IY M AO|skyline S K AY L AY N|callum K AE L AX M|promise P R AO M IH S|mostly M OW S T L IY|whoever HH UW EH V AX|records R EH K AO D Z|private P R AY V AX T|spoken S P OW K AX N|driven D R IH V AX N|given G IH V AX N|towards T AX W AO D Z|sure's SH AO Z|payment P EY M AX N T|man M AE N|human HH Y UW M AX N|stories S T AO R IY Z|story S T AO R IY|sugar SH UH G AX|onion AH N Y AX N|onions AH N Y AX N Z|nose N OW Z|loser L UW Z AX|losing L UW Z IH NG|both B OW TH|most M OW S T|post P OW S T|ghost G OW S T|kind K AY N D|find F AY N D|mind M AY N D|child CH AY L D|climb K L AY M|tomato T AX M AA T OW|banana B AX N AA N AX|fitzroy F IH T S R OY|collingwood K AO L IH NG W UH D|brayden B R EY D AX N|vince V IH N S|kaz K AE Z|davo D EY V OW|mick M IH K|lygon L AY G AX N|yarra Y AE R AX|kilda K IH L D AX|australia AO S T R EY L Y AX|sunday S AH N D EY|saturday S AE T AX D EY|phone F OW N|phones F OW N Z|photo F OW T OW|metre M IY T AX|metres M IY T AX Z|kilo K IY L OW|honest AO N AX S T|honestly AO N AX S T L IY|actually AE K CH UW AX L IY|probably P R AO B AX B L IY|serious S IY AX R IY AX S|air EH AX|fair F EH AX|hair HH EH AX|chair CH EH AX|housemate HH AW S M EY T|house HH AW S|girlfriend G ER L F R EH N D|quiet K W AY AX T|toilet T OY L AX T|kitchen K IH CH AX N|chicken CH IH K AX N|fridge F R IH JH|garage G AE R AA ZH|colour K AH L AX|favourite F EY V R IH T|different D IH F R AX N T|interesting IH N T R AX S T IH NG|evening IY V N IH NG|seven S EH V AX N|eleven AX L EH V AX N|hundred HH AH N D R AX D|thousand TH AW Z AX N D|million M IH L Y AX N|zero Z IY R OW|twelve T W EH L V|twenty T W EH N T IY|been B IY N|tonight T AX N AY T|today T AX D EY|together T AX G EH DH AX|about AX B AW T|away AX W EY|around AX R AW N D|course K AO S|force F AO S|door's D AO Z|clothes K L OW DH Z|minutes' M IH N AX T S|use Y UW Z|used Y UW Z D|mirror M IH R AX|steal S T IY L|stolen S T OW L AX N|engine EH N JH AX N|machine M AX SH IY N|magazine M AE G AX Z IY N|chef SH EH F|suppose S AX P OW Z|supposed S AX P OW Z D`.split('|')) {
  const [w, ...p] = row.trim().split(' ');
  W[w] = p;
}
// words said lightly, with no beat of their own
const LIGHT = new Set(('a an the to of and or but if in on at by for from with as is are was were be been am do does did has have had can could will would shall should may might must i you he she it we they me him her us them my your his its our their '
  + "that this there than then so just some i'm it's that's he's she's we're you're they're i'll i've i'd you'll you've we'll gonna gotta up out").split(' '));
const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function sayNumber(n) {
  if (n < 20) return [NUM[n]];
  if (n < 100) return [TENS[Math.floor(n / 10)], ...(n % 10 ? [NUM[n % 10]] : [])];
  if (n < 1000) return [NUM[Math.floor(n / 100)], 'hundred', ...(n % 100 ? ['and', ...sayNumber(n % 100)] : [])];
  if (n < 1e6) return [...sayNumber(Math.floor(n / 1000)), 'thousand', ...(n % 1000 ? sayNumber(n % 1000) : [])];
  return [...sayNumber(Math.floor(n / 1e6) % 1000), 'million', ...(n % 1e6 ? sayNumber(n % 1e6) : [])];
}

// Letter-to-sound rules, tried in order at each letter: [letters, what must come before, what must come after, sounds].
// Before and after are regular expressions on the rest of the word (null: anything); C is a consonant, V a vowel letter
const C = '[bcdfghjklmnpqrstvwxz]', V = '[aeiouy]';
const RULES = {};
const rule = (letters, before, after, sounds) => { (RULES[letters[0]] ||= []).push([letters, before && new RegExp(`(?:${before})$`), after && new RegExp(`^(?:${after})`), sounds ? sounds.split(' ') : []]); };
[ // --- a
  ['augh', null, null, 'AO'], ['air', null, null, 'EH AX'], ['are', null, '$', 'EH AX'], ['ar', null, 'r', 'AE'], ['ar', '^w|[^e]w|qu', null, 'AO'], ['ar', '^.*' + V + '.*', '[ds]?$', 'AX'], ['ar', null, '[aeiou]', 'EH AX R'], ['ar', null, null, 'AA'],
  ['ai', null, null, 'EY'], ['ay', null, null, 'EY'], ['au', null, null, 'AO'], ['aw', null, null, 'AO'], ['all', null, null, 'AO L'], ['al', null, 'k', 'AO'], ['a', null, 'ss$|sk|st$|nce$|lf|th$|ft', 'AA'], ['al', V + '.*', 's?$', 'AX L'], ['able', V + '.*', '$', 'AX B AX L'],
  ['age', V + '.*', '$', 'IH JH'], ['a', null, 'tion|' + C + '(e[ds]?|ing|er|ers|y)$', 'EY'], ['a', null, C + 'le', 'EY'], ['a', '^w|^sw|^qu|^squ', '[^gkx]', 'AO'], ['a', null, '$', 'AX'], ['a', '^', C + V, 'AX'], ['a', V + '.*', 'n[ct]?[es]?$|t$', 'AX'], ['a', null, null, 'AE'],
  // --- b
  ['bb', null, null, 'B'], ['b', 'm', '(s|ed|er|ing)?$', ''], ['bt', null, '$', 'T'], ['b', null, null, 'B'],
  // --- c
  ['cch', null, null, 'CH'], ['ch', null, 'r|l', 'K'], ['ch', '^s', null, 'K'], ['ch', null, null, 'CH'], ['cc', null, '[ei]', 'K S'], ['ck', null, null, 'K'], ['cc', null, null, 'K'], ['cious', null, null, 'SH AX S'], ['cial', null, null, 'SH AX L'], ['cian', null, null, 'SH AX N'], ['c', null, '[eiy]', 'S'], ['c', null, null, 'K'],
  // --- d
  ['dge', null, 's?$', 'JH'], ['dg', null, null, 'JH'], ['dd', null, null, 'D'], ['d', null, null, 'D'],
  // --- e
  ['eigh', null, null, 'EY'], ['ear', null, 'n|th|ly', 'ER'], ['ear', null, null, 'IY AX'], ['eer', null, null, 'IY AX'], ['ere', null, '$', 'IY AX'], ['eau', null, null, 'OW'], ['ee', null, null, 'IY'], ['ead', null, '$', 'EH D'], ['ea', null, null, 'IY'], ['ei', '[c]', null, 'IY'], ['ei', null, null, 'EY'],
  ['ew', '[rljc]h?', null, 'UW'], ['ew', null, null, 'Y UW'], ['eu', null, null, 'Y UW'], ['ey', V + '.*', '$', 'IY'], ['ey', null, null, 'EY'], ['er', null, 'r', 'EH'], ['er', '^.*' + V + '.*', '(s|ed|ing|ly)?$', 'AX'], ['er', null, '[aiou]', 'EH R'], ['er', null, null, 'ER'],
  ['ed', '[td]', '$', 'IH D'], ['ed', '[pkfsxc]|sh|ch', '$', 'T'], ['ed', V + '.*' + C, '$', 'D'], ['es', '[sxz]|ch|sh|c|g', '$', 'IH Z'], ['es', V + '.*' + C, '$', 'Z'], ['e', V + '.*', '$', ''], ['e', '^[^aeiouy]*', '$', 'IY'], ['e', V + '.*', '(ly|ment|less|ful|ness)', ''],
  ['el', V + '.*', '$', 'AX L'], ['en', V + '.*', '(s|ed|t|ce)?$', 'AX N'], ['e', '^[rdbp]r?', C + V, 'IH'], ['e', V + '.*', '[ts]?$', 'AX'], ['e', null, C + 'e$', 'IY'], ['e', null, null, 'EH'],
  // --- f, g
  ['ff', null, null, 'F'], ['f', null, null, 'F'],
  ['gh', '^', null, 'G'], ['gh', null, null, ''], ['gn', '^', null, 'N'], ['gn', null, '(s|ed)?$', 'N'], ['gg', null, null, 'G'], ['gu', null, '[eiy]', 'G'], ['g', '^', 'e[tr]|i[vrg]', 'G'], ['ge', null, '$', 'JH'], ['g', null, '[eiy]', 'JH'], ['g', null, null, 'G'],
  // --- h
  ['h', V, '(' + C + '|$)', ''], ['h', null, null, 'HH'],
  // --- i
  ['igh', null, null, 'AY'], ['ign', null, '(s|ed)?$', 'AY N'], ['ing', null, '(s|ly)?$', 'IH NG'], ['ir', null, 'r', 'IH'], ['ire', null, null, 'AY AX'], ['ir', null, null, 'ER'], ['ious', null, null, 'IY AX S'], ['ie', C, 'v|c|f|ld|ce', 'IY'], ['ied', null, '$', 'AY D'], ['ies', V + '.*', '$', 'IY Z'], ['ie', V + '.*', '$', 'IY'], ['ie', null, '$', 'AY'],
  ['i', null, 'nd$|ld$|nds$', 'AY'], ['ine', V + '.*', '$', 'IY N'], ['ive', V + '.*', '$', 'IH V'], ['ice', V + '.*', '$', 'IH S'], ['i', null, C + '(e[drs]?|ing|er|ers)$', 'AY'], ['io', null, null, 'IY AX'], ['ia', null, null, 'IY AX'], ['i', null, '$', 'IY'], ['i', null, null, 'IH'],
  // --- j k l m n
  ['j', null, null, 'JH'], ['kn', '^', null, 'N'], ['kk', null, null, 'K'], ['k', null, null, 'K'], ['le', C, '$', 'AX L'], ['les', C, '$', 'AX L Z'], ['led', C + C, '$', 'AX L D'], ['ll', null, null, 'L'], ['l', null, null, 'L'], ['mm', null, null, 'M'], ['m', null, null, 'M'], ['ng', null, '(er|ed|s|ing)?$', 'NG'], ['n', null, 'k|g', 'NG'], ['nn', null, null, 'N'], ['n', null, null, 'N'],
  // --- o
  ['ough', null, 't', 'AO'], ['ough', null, null, 'OW'], ['oar', null, null, 'AO'], ['oa', null, null, 'OW'], ['oor', null, null, 'AO'], ['ook', null, null, 'UH K'], ['oo', null, null, 'UW'], ['oi', null, null, 'OY'], ['oy', null, null, 'OY'], ['our', V + '.*', '$', 'AX'], ['our', null, null, 'AO'], ['ous', null, null, 'AX S'], ['ould', null, null, 'UH D'], ['ou', null, null, 'AW'], ['ow', null, '[nld]', 'AW'], ['ow', V + '.*', '$', 'OW'], ['ow', '^[cbhvn]|^pl|^br', null, 'AW'], ['ow', null, null, 'OW'],
  ['or', '^w', null, 'ER'], ['or', V + '.*', 's?$', 'AX'], ['ore', null, null, 'AO'], ['or', null, 'r', 'AO'], ['or', null, null, 'AO'], ['oe', null, '$', 'OW'], ['o', null, '$', 'OW'], ['o', null, C + '(e[drs]?|ing|er|ers|y)$', 'OW'], ['o', null, 'ld|lt|st$|ll$', 'OW'], ['on', V + '.*', 's?$', 'AX N'], ['o', V + '.*', '[mt]$', 'AX'], ['o', null, null, 'AO'],
  // --- p q r
  ['ph', null, null, 'F'], ['pp', null, null, 'P'], ['ps', '^', null, 'S'], ['p', null, null, 'P'], ['que', null, '$', 'K'], ['qu', null, null, 'K W'], ['q', null, null, 'K'], ['rrh?', null, null, 'R'], ['rr', null, null, 'R'], ['rh', null, null, 'R'], ['r', V, '(' + C + '|$|e$|es$)', ''], ['r', null, null, 'R'],
  // --- s
  ['ssion', null, null, 'SH AX N'], ['sion', V, null, 'ZH AX N'], ['sion', null, null, 'SH AX N'], ['sure', null, '$', 'ZH AX'], ['sch', null, null, 'S K'], ['sh', null, null, 'SH'], ['sc', null, '[eiy]', 'S'], ['ss', null, null, 'S'], ['s', '[^aeiouyptkfs]|' + V + '[aeiouyw]?|ng', '$', 'Z'], ['s', V, '(e[ds]?$|ing$|y$)', 'Z'], ['s', null, null, 'S'],
  // --- t
  ['tch', null, null, 'CH'], ['tion', null, null, 'SH AX N'], ['tial', null, null, 'SH AX L'], ['ture', null, null, 'CH AX'], ['th', null, '(e|er|ey|ese|ing)$', 'DH'], ['th', '^', '(at|is|en|us|an$|ose|e)', 'DH'], ['th', null, null, 'TH'], ['tt', null, null, 'T'], ['t', 's', 'le|en$', ''], ['t', null, null, 'T'],
  // --- u
  ['ur', null, 'r', 'AH'], ['ure', null, '$', 'Y AO'], ['ur', null, null, 'ER'], ['ui', '[rlsj]', null, 'UW'], ['ue', '[rlsj]', null, 'UW'], ['ue', null, '$', 'Y UW'], ['u', '[rlsj]|ch', C + '(e|es|ed|ing|er|y)$', 'UW'], ['u', null, C + '(e|es|ed|ing|er|y)$', 'Y UW'], ['u', '^', 'n[iy]|s[eiu]', 'Y UW'], ['u', 'q|g', V, 'W'], ['u', null, '$', 'UW'], ['ul', V + '.*', '$', 'AX L'], ['u', '^p|^b|^f', 'll|sh', 'UH'], ['um', V + '.*', '$', 'AX M'], ['us', V + '.*', '$', 'AX S'], ['u', null, null, 'AH'],
  // --- v w x y z
  ['v', null, null, 'V'], ['wh', null, 'o', 'HH'], ['wh', null, null, 'W'], ['wr', '^', null, 'R'], ['w', V, '(' + C + '|$)', ''], ['w', null, null, 'W'], ['x', '^', null, 'Z'], ['x', null, null, 'K S'],
  ['y', '^', V, 'Y'], ['y', '^' + C + '+', '$', 'AY'], ['y', '^' + C + '*', C + 'e', 'AY'], ['y', C, '$', 'IY'], ['y', null, '$', 'IY'], ['y', V, V, 'Y'], ['y', null, null, 'IH'], ['zz', null, null, 'Z'], ['z', null, null, 'Z']
].forEach((r) => rule(...r));

const cache = new Map();
/** One word (lower case, letters and apostrophes) as its speech sounds */
export function wordSounds(word) {
  let out = cache.get(word);
  if (out) return out;
  out = W[word];
  if (!out && /'s$/.test(word)) { const b = wordSounds(word.slice(0, -2)); out = [...b, /^(P|T|K|F|TH)$/.test(b[b.length - 1]) ? 'S' : /^(S|Z|SH|CH|JH)$/.test(b[b.length - 1]) ? 'AX Z'.split(' ')[1] : 'Z']; }
  if (!out && /in'$/.test(word)) { const b = wordSounds(`${word.slice(0, -1)}g`); out = [...b.slice(0, -1), 'N']; }
  if (!out) { // (an ending on a word that is in the list)
    const m = /^(.{3,}?)(s|ing|ed|ly|er)$/.exec(word);
    if (m && W[m[1]]) { const b = W[m[1]], l = b[b.length - 1]; out = [...b, ...(m[2] === 'ing' ? ['IH', 'NG'] : m[2] === 'ly' ? ['L', 'IY'] : m[2] === 'er' ? ['AX'] : m[2] === 's' ? [/^(P|T|K|F|TH)$/.test(l) ? 'S' : 'Z'] : /^(T|D)$/.test(l) ? ['IH', 'D'] : [/^(P|K|F|S|SH|CH|TH)$/.test(l) ? 'T' : 'D'])]; }
  }
  if (!out) {
    const w = word.replace(/[^a-z]/g, '').normalize('NFD');
    out = [];
    if (w.length && !/[aeiouy]/.test(w)) { // letters said one by one (BMW, TV)
      const N = { b: 'B IY', c: 'S IY', d: 'D IY', f: 'EH F', g: 'JH IY', h: 'EY CH', j: 'JH EY', k: 'K EY', l: 'EH L', m: 'EH M', n: 'EH N', p: 'P IY', q: 'K Y UW', r: 'AA', s: 'EH S', t: 'T IY', v: 'V IY', w: 'D AH B Y UW', x: 'EH K S', z: 'Z EH D' };
      for (const ch of w.slice(0, 6)) out.push(...N[ch].split(' '));
    } else for (let i = 0; i < w.length;) {
      const before = w.slice(0, i);
      let hit = null;
      for (const r of RULES[w[i]] || []) {
        if (!w.startsWith(r[0], i) || r[1] && !r[1].test(before) || r[2] && !r[2].test(w.slice(i + r[0].length))) continue;
        hit = r; break;
      }
      if (!hit) { i++; continue; }
      for (const s of hit[3]) if (out[out.length - 1] !== s || VOWEL.has(s)) out.push(s);
      i += hit[0].length;
    }
  }
  cache.set(word, out);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------------
// The line
const PAUSE = { ',': 0.16, ';': 0.24, ':': 0.24, '-': 0.2, '.': 0.36, '!': 0.36, '?': 0.36, '…': 0.45 };
/** Words with their place in the text and the pause after each */
export function splitWords(text) {
  const out = [], re = /(\$?\d[\d,]*(?:\.\d+)?%?)|([A-Za-zÀ-ÿ]+(?:['’][A-Za-z]+)*['’]?)|(\.\.\.|…|[,;:.!?]|\s[-–—]+\s|—|–)/g;
  let m;
  while ((m = re.exec(text))) {
    if (m[3]) {
      const k = m[3].trim(), p = PAUSE[k === '...' ? '…' : /^[-–—]/.test(k) ? '-' : k] || 0;
      if (out.length) { const w = out[out.length - 1]; w.pause = Math.max(w.pause, p); w.mark = k; }
    } else if (m[1]) {
      const n = parseInt(m[1].replace(/[^\d.]/g, ''), 10) || 0;
      const say = [...sayNumber(Math.min(n, 999999999)), ...(m[1][0] === '$' ? ['dollars'] : []), ...(m[1].endsWith('%') ? ['percent'] : [])];
      say.forEach((s) => out.push({ text: s, at: m.index, pause: 0, num: true }));
    } else out.push({ text: m[2].toLowerCase().replace(/’/g, "'").replace(/^(.*[^n])'$/, '$1'), at: m.index, pause: 0, loud: m[2].length > 2 && m[2] === m[2].toUpperCase() });
  }
  return out;
}

/** The text as sounds with natural lengths: { sounds: [{ p, t, d, word, stress }], words: [{ text, at, t, end, accent }], dur } (seconds) */
export function buildTrack(text) {
  const words = splitWords(String(text || ''));
  // the beats: content words, the strongest on the last of each phrase and on words in capitals
  words.forEach((w) => { w.accent = w.loud ? 1 : LIGHT.has(w.text) ? 0 : 0.55; });
  for (let i = 0, last = -1; i < words.length; i++) {
    if (words[i].accent > 0) last = i;
    if (words[i].pause >= 0.16 || i === words.length - 1) { if (last >= 0) words[last].accent = 1; last = -1; }
    if (/^(not|never|no|don't|can't|won't|bloody|really|every|always)$/.test(words[i].text)) words[i].accent = Math.max(words[i].accent, 0.8);
  }
  const sounds = [];
  let t = 0;
  const push = (p, d, word, stress) => { sounds.push({ p, t, d, word, stress }); t += d; };
  words.forEach((w, wi) => {
    const S = wordSounds(w.text);
    w.t = t;
    // which vowel carries the word's stress: the first full one, but after a light opening (a-, be-, re-, to-) the next, and before -tion the one before it
    const vs = S.map((s, i) => [s, i]).filter(([s]) => VOWEL.has(s));
    let main = (vs.find(([s]) => s !== 'AX') || vs[0] || [null, -1])[1];
    if (vs.length > 1 && /^(re|de|be|ex|en|in|con|com|sur|for)[a-z]{3,}/.test(w.text) && /(ct|nd|pt|rt|nt|ve|se|re|te|le|in|ay|ss|ke)$/.test(w.text)) main = vs[1][1];
    const tion = w.text.search(/(t|s)ion/);
    if (tion > 0 && vs.length > 1) main = vs[Math.max(0, vs.length - 2)][1];
    const light = w.accent === 0, last = w.pause >= 0.16 || wi === words.length - 1;
    S.forEach((s, i) => {
      const isV = VOWEL.has(s), str = i === main ? 0.35 + 0.65 * w.accent : 0;
      const end = last && i >= S.length - 3; // (the end of a phrase slows)
      const k = (isV ? (i === main ? (light ? 0.75 : 1.05 + 0.25 * w.accent) : 0.72) : light ? 0.85 : 1) * (end ? 1.3 : 1) / 1000;
      if (Array.isArray(P[s])) {
        if (typeof P[s][0] === 'string') { const [a, b] = P[s]; push(a, 95 * k, wi, str); push(b, 75 * k, wi, str * 0.6); } else push(s, P[s][0] * k, wi, str);
      }
    });
    w.end = t;
    if (w.pause && wi < words.length - 1) push('_', w.pause, wi, 0);
  });
  return { text, sounds, words, dur: t };
}
/** The same line stretched (or squeezed) to take `dur` seconds from `from` */
export function stretch(track, dur, from = 0) {
  const k = track.dur > 0 ? dur / track.dur : 1;
  for (const s of track.sounds) { s.t = from + s.t * k; s.d *= k; }
  for (const w of track.words) { w.t = from + w.t * k; w.end = from + w.end * k; }
  track.dur = from + dur;
  return track;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Fitting it to a recording
const HOP = 0.012;
/** Loudness (0..1, dB-shaped) and hiss (0..1, how much of it is high) every HOP seconds of a mono signal */
export function analyse(data, rate) {
  const hop = Math.round(rate * HOP), n = Math.max(1, Math.floor(data.length / hop)), loud = new Float32Array(n), hiss = new Float32Array(n);
  let peak = 1e-6;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i * hop - (hop >> 1)), b = Math.min(data.length, a + hop * 2);
    let e = 0, h = 0, prev = data[a] || 0;
    for (let k = a; k < b; k++) { const x = data[k], d = x - prev; e += x * x; h += d * d; prev = x; }
    loud[i] = Math.sqrt(e / Math.max(1, b - a));
    // (the difference signal's energy over the signal's: its mean frequency. 0.35 at about 1.4 kHz and up is a hiss)
    hiss[i] = e > 1e-9 ? Math.min(1, Math.sqrt(h / e) * (rate / 24000) / 1.1) : 0;
    if (loud[i] > peak) peak = loud[i];
  }
  const sorted = Float32Array.from(loud).sort(), top = sorted[Math.floor(n * 0.95)] || peak;
  const floor = Math.max(top * 0.012, Math.min(sorted[Math.floor(n * 0.05)] || 0, top * 0.06));
  for (let i = 0; i < n; i++) loud[i] = Math.max(0, Math.min(1, Math.log(Math.max(loud[i], floor) / floor) / Math.log(top / floor)));
  return { loud, hiss, hop: HOP, dur: n * HOP };
}
const WANT = { v: [0.92, 0.18], n: [0.68, 0.14], f: [0.5, 0.75], s: [0.3, 0.35], h: [0.45, 0.4] };
/** Lay a track's sounds over a recording (see the top of the file). Changes the track in place: its times become the clip's */
export function align(track, A) {
  const N = A.loud.length, h = A.hop;
  const src = track.sounds.filter((s) => s.p !== '_');
  if (!src.length || N < 8) return stretch(track, A.dur);
  // the voice's own first and last moment
  let i0 = 0, i1 = N - 1;
  while (i0 < N - 1 && !(A.loud[i0] > 0.3 && A.loud[Math.min(N - 1, i0 + 2)] > 0.3)) i0++;
  while (i1 > i0 && !(A.loud[i1] > 0.3 && A.loud[Math.max(0, i1 - 2)] > 0.3)) i1--;
  i0 = Math.max(0, i0 - 3); i1 = Math.min(N, i1 + 4);
  // units: the sounds, with a possible silence after each word (of any length, or none)
  const units = [];
  src.forEach((s, i) => {
    units.push(s);
    const nx = src[i + 1];
    if (nx && nx.word !== s.word) units.push({ p: '_', word: s.word, gap: track.words[s.word].pause || 0 });
  });
  let quiet = 0;
  for (let i = i0; i < i1; i++) if (A.loud[i] < 0.16) quiet++;
  const natural = src.reduce((a, s) => a + s.d, 0), pace = Math.max(0.5, Math.min(2.2, ((i1 - i0 - quiet * 0.8) * h) / natural));
  const T = i1 - i0, U = units.length, INF = 1e9;
  const prefix = (f) => { const c = new Float64Array(T + 1); for (let i = 0; i < T; i++) c[i + 1] = c[i] + f(i + i0); return c; };
  const costs = {};
  for (const [k, [l, z]] of Object.entries(WANT)) costs[k] = prefix((i) => { const a = A.loud[i] - l, b = A.hiss[i] - z; return (k === 'v' && a > 0 ? 0 : a * a * (k === 's' ? 1.2 : 2)) + b * b * (k === 'f' ? 1.6 : k === 'v' || k === 'n' ? 1.1 : 0.2); });
  costs._ = prefix((i) => { const a = Math.max(0, A.loud[i] - 0.08); return a * a * 7 + (a > 0 ? 0.02 : -0.05); });
  // best[u][t]: the least cost of the first u units ending at frame t
  let best = new Float64Array(T + 1).fill(INF); best[0] = 0;
  const back = [];
  for (let u = 0; u < U; u++) {
    const s = units[u], next = new Float64Array(T + 1).fill(INF), from = new Int32Array(T + 1).fill(-1), c = costs[P[s.p][7]];
    if (s.p === '_') {
      const max = Math.min(T, Math.round(1.6 / h));
      for (let t = 0; t <= T; t++) {
        if (best[t] >= INF) continue;
        // no gap at all
        const none = best[t] + (s.gap >= 0.3 ? 0.5 : s.gap ? 0.2 : 0);
        if (none < next[t]) { next[t] = none; from[t] = t; }
        const open = best[t] + (s.gap ? 0 : 0.7);
        for (let d = 3; d <= max && t + d <= T; d++) { const v = open + c[t + d] - c[t]; if (v < next[t + d]) { next[t + d] = v; from[t + d] = t; } }
      }
    } else {
      const want = Math.max(2, s.d * pace / h), lo = Math.max(1, Math.floor(want * 0.4)), hi = Math.max(lo + 2, Math.ceil(want * 2.6)), wt = P[s.p][7] === 'v' ? 1.0 : 1.5;
      const dc = []; for (let d = lo; d <= hi; d++) { const q = Math.log(d / want); dc.push(q * q * wt); }
      for (let t = 0; t < T; t++) {
        const b = best[t];
        if (b >= INF) continue;
        for (let d = lo; d <= hi && t + d <= T; d++) { const v = b + dc[d - lo] + c[t + d] - c[t]; if (v < next[t + d]) { next[t + d] = v; from[t + d] = t; } }
      }
    }
    back.push(from); best = next;
  }
  if (best[T] >= INF) return stretch(track, (i1 - i0) * h, i0 * h);
  const out = [];
  for (let u = U - 1, t = T; u >= 0; u--) { const f = back[u][t]; if (t > f) out.push({ ...units[u], t: (f + i0) * h, d: (t - f) * h, stress: units[u].stress || 0 }); t = f; }
  out.reverse();
  track.sounds = out;
  track.words.forEach((w, i) => { const mine = out.filter((s) => s.word === i && s.p !== '_'); if (mine.length) { w.t = mine[0].t; w.end = mine[mine.length - 1].t + mine[mine.length - 1].d; } });
  track.dur = i1 * h;
  track.loud = A;
  return track;
}

// ---------------------------------------------------------------------------------------------------------------------------
// The mouth at a moment
export const newMouth = () => ({ jaw: 0, round: 0, close: 0, tuck: 0, lift: 0, tongue: 0, stress: 0, talking: 0, sound: '_', word: -1 });
const smooth = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
/** The mouth at `t` seconds into a track: jaw 0..1, round -1 (wide) .. 1 (rounded), close, tuck, lift, tongue 0..1 */
export function sample(track, t, out = newMouth()) {
  const S = track.sounds;
  out.jaw = out.round = out.close = out.tuck = out.lift = out.tongue = out.stress = out.talking = 0; out.sound = '_'; out.word = -1;
  if (!S.length || t < S[0].t - 0.12 || t > track.dur + 0.2) return out;
  let lo = 0, hi = S.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S[m].t <= t) lo = m; else hi = m - 1; }
  let wj = 0, j = 0, wr = 0, r = 0, wl = 0, l = 0, tg = 0, close = 0, tuck = 0, stress = 0, shut = 0, part = 0;
  // (the lips and jaw are on their way ~40 ms before the sound is heard)
  const at = t + 0.03;
  for (let i = Math.max(0, lo - 4); i <= Math.min(S.length - 1, lo + 5); i++) {
    const s = S[i], q = P[s.p], mid = s.t + s.d * 0.5, half = s.d * 0.5, away = Math.abs(at - mid) - half * 0.55, k = away <= 0 ? 1 : Math.exp(-away / 0.036);
    if (s.p === '_') { const w = Math.min(1.6, s.d / 0.1) * k; wj += w * 1.3; wr += w * 0.4; wl += w; continue; }
    const big = q[7] === 'v' ? 0.72 + 0.38 * s.stress : 1; // (a stressed vowel opens more, an unstressed one is mumbled)
    const dj = q[5] * k, dr = q[6] * k;
    wj += dj; j += dj * q[1] * big;
    wr += dr; r += dr * q[2];
    const dl = (q[3] ? 1 : 0.5) * k; wl += dl; l += dl * q[3];
    tg = Math.max(tg, q[4] * k);
    // the lips meeting, and the lip under the teeth: always all the way, over the middle of the sound
    if (CLOSED.has(s.p) || TUCKED.has(s.p)) {
      const hold = Math.max(0.018, s.d * 0.36), off = Math.abs(t + 0.016 - mid) - hold, c = smooth(1 - off / 0.045);
      const slow = smooth(1 - off / 0.1); if (CLOSED.has(s.p)) shut = Math.max(shut, slow); else part = Math.max(part, slow); // (the jaw is heavier than the lips: it leaves sooner and comes back later)
      if (CLOSED.has(s.p)) close = Math.max(close, c); else tuck = Math.max(tuck, c);
    }
    if (q[7] === 'v') stress = Math.max(stress, s.stress * k);
  }
  // (at the ends, a pull back to shut)
  const first = S[0].t, last = track.dur, edge = Math.min(smooth((t - first + 0.12) / 0.12), 1 - smooth((t - last + 0.02) / 0.14));
  out.jaw = wj > 0.02 ? (j / Math.max(wj, 0.35)) * (1 - 0.92 * shut) * (1 - 0.6 * part) * edge : 0;
  out.round = wr > 0.02 ? (r / Math.max(wr, 0.3)) * edge : 0;
  out.lift = wl > 0.02 ? (l / Math.max(wl, 0.3)) * edge * (1 - close) : 0;
  out.close = close * edge; out.tuck = tuck * edge * (1 - close * close); out.tongue = tg * edge; out.stress = stress * edge;
  const cur = S[lo];
  if (t <= cur.t + cur.d + 1e-6) { out.sound = cur.p; out.word = cur.word; }
  out.talking = out.sound === '_' ? 0 : 1;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------------
/** A line being said: what js/voice-manager.js hands the cast each frame. `who`: a story name ('Vince', 'You') or null.
 *  time(): seconds into the track, or -1 before the voice starts */
export function createUtterance(text, who, dur, now = () => performance.now() / 1000) {
  const track = buildTrack(text), natural = track.dur;
  let mode = 'wait', start = now(), clip = null, rate = 1, at = 0, seen = 0, words = 0;
  const U = {
    text, who, track, done: false,
    get mode() { return mode; },
    /** No sound to follow (muted, no voice): the mouth reads the line at its own pace */
    silent(d = dur) { mode = 'free'; stretch(track, d); start = now(); return U; },
    /** A recording: its samples (measured once, kept in `store`) and a clock giving seconds into it */
    recording(A, clock) { align(track, A); clip = clock; mode = 'clip'; return U; },
    /** The browser's voice: it began / it is at character i of the text */
    began() { if (mode === 'speech') return; mode = 'speech'; stretch(track, dur); at = 0; seen = now(); start = seen; },
    boundary(i) {
      if (mode !== 'speech') U.began();
      let k = -1;
      for (let n = 0; n < track.words.length; n++) if (track.words[n].at <= i) k = track.words[n].at === i && k >= 0 && track.words[k].at === i ? k : n;
      if (k < 0) return;
      const t = now(), w = track.words[k], el = t - start;
      // the real pace so far, once there is enough to go by
      if (k > 1 && el > 0.5 && w.t > 0.3) rate = Math.max(0.55, Math.min(1.9, w.t / el));
      at = w.t; seen = t; words++;
    },
    end() { U.done = true; mode = 'over'; },
    time() {
      if (mode === 'clip') return clip();
      if (mode === 'free') return now() - start;
      if (mode !== 'speech') return -1;
      let t = at + (now() - seen) * rate;
      // (with boundaries to go by, it never runs more than a word past the last one heard)
      if (words > 1) { const n = track.words.find((w) => w.t > at + 1e-4); if (n) t = Math.min(t, n.end); }
      return t;
    },
    natural
  };
  return U;
}
