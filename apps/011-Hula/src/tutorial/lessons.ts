/** 闖關教學的關卡內容。固定題目與固定牌局，判定與台數都交給規則引擎。 */
import { scoreHand, waitingTiles, removeTiles, type Action, type ScoringHand, type Tile } from '../engine'
import { tileName } from '../labels/tileName'
import type { TutorialDeal } from './deal'

export interface Option {
  label: string
  /** 有牌面時畫面只顯示牌，label 給輔助工具讀。 */
  tiles?: Tile[]
  /** 選錯的原因；正確答案沒有這一項。 */
  why?: string
}

export interface ChoiceStep {
  kind: 'choice'
  prompt: string
  /** 題目要看的牌；tiles 之外的副露另外列在 melds。 */
  tiles?: Tile[]
  melds?: Tile[][]
  options: Option[]
  /** 答對後的解說。 */
  explain: string
}

export interface TableStep {
  kind: 'table'
  prompt: string
  deal: TutorialDeal
  /** 做對回傳 null，否則回傳原因。 */
  check: (action: Action) => string | null
  explain: string
}

export type Step = ChoiceStep | TableStep

export interface Lesson {
  id: string
  title: string
  summary: string
  steps: Step[]
}

const hand = (codes: string) => codes.split(' ') as Tile[]

const tiles = (codes: string, why?: string): Option => ({
  label: hand(codes).map(tileName).join(''),
  tiles: hand(codes),
  why,
})

const TILE_STEPS: Step[] = [
  {
    kind: 'choice',
    prompt: '數牌分三種花色：萬、筒、條，各有一到九。哪一張是「五筒」？',
    options: [
      tiles('s5', '這是五條。條子畫的是一根根竹節，筒子畫的是圓圈。'),
      tiles('m5', '這是五萬。萬子上面寫著數字和「萬」字，筒子畫的是圓圈。'),
      tiles('p5'),
      tiles('p8', '花色對了，但這是八筒。數數看圓圈有幾個。'),
    ],
    explain: '圓圈是筒子，竹節是條子，寫「萬」字的是萬子。數牌和字牌每一種都有四張。',
  },
  {
    kind: 'choice',
    prompt: '字牌有四張風牌（東南西北）和三張三元牌（中發白）。哪一張是「白板」？',
    options: [
      tiles('P'),
      tiles('F', '這是青發，三元牌之一。白板是一個空心的方框。'),
      tiles('N', '這是北風，屬於風牌。三元牌是中、發、白。'),
      tiles('p1', '這是一筒，是數牌不是字牌。'),
    ],
    explain: '字牌沒有數字，只能湊三張一樣的，不能湊順子。',
  },
  {
    kind: 'choice',
    prompt: '另外還有八張花牌：春夏秋冬、梅蘭竹菊。哪一張是花牌？',
    options: [
      tiles('S', '這是南風，是字牌。花牌寫的是春夏秋冬或梅蘭竹菊。'),
      tiles('s1', '這是一條，是數牌。'),
      tiles('h5'),
      tiles('Z', '這是紅中，是三元牌。'),
    ],
    explain: '花牌不留在手上，摸到就亮出來，再從牌尾補一張，而且每張花都能算台。',
  },
  {
    kind: 'choice',
    prompt: '三張一組叫「面子」：順子（同花色連號）或刻子（三張一樣）。下面哪一組是面子？',
    options: [
      tiles('s7 s8 p9', '順子必須同一花色；七條、八條接九筒不行。'),
      tiles('E S W', '字牌沒有順序，東南西不能組成順子。'),
      tiles('m8 m9 m1', '數字不能從九繞回一。'),
      tiles('m2 m3 m4'),
    ],
    explain: '胡牌就是湊出五組面子，再加一對一樣的牌當「將眼」。',
  },
]

/** 打出 target 才算對；其他牌依所在的牌組說明為什麼該留。 */
function discardOnly(target: Tile, keep: [codes: string, why: string][]): TableStep['check'] {
  return (action) => {
    if (action.type !== 'discard') return `這一步先不要聽牌，直接把${tileName(target)}打掉就好。`
    if (action.tile === target) return null
    const why = keep.find(([codes]) => hand(codes).includes(action.tile))?.[1]
    return `${tileName(action.tile)}先留著：${why ?? '它和旁邊的牌有關聯'}。`
  }
}

const DRAW_STEPS: Step[] = [
  {
    kind: 'table',
    prompt: '每一輪摸一張、打一張。你剛摸到右邊那張北風，把用不到的牌打掉：點一下選取，再點一下打出。',
    deal: { hand: hand('m1 m2 m3 m5 m6 p2 p3 p4 p7 p7 s3 s4 s5 s7 s8 s9'), draws: hand('N') },
    check: discardOnly('N', [
      ['m1 m2 m3 p2 p3 p4 s3 s4 s5 s7 s8 s9', '它和另外兩張已經組成順子'],
      ['m5 m6', '五萬、六萬再來四萬或七萬就是順子'],
      ['p7', '兩張七筒是一對，可以當將眼'],
    ]),
    explain: '孤單的字牌最難湊成面子，通常先打。打出後換下家摸牌，順序是逆時針。',
  },
  {
    kind: 'table',
    prompt: '起手的花牌會自動亮出並從牌尾補一張。手上哪一張最沒用？打掉它。',
    deal: {
      hand: hand('m2 m3 m4 p5 p6 p7 p9 p9 s1 s2 s3 Z Z Z W h5'),
      draws: hand('s7'),
      replacements: hand('s6'),
    },
    check: discardOnly('W', [
      ['m2 m3 m4 p5 p6 p7 s1 s2 s3', '它和另外兩張已經組成順子'],
      ['Z', '三張紅中是刻子，而且能算台'],
      ['p9', '兩張九筒是一對，可以當將眼'],
      ['s6 s7', '六條、七條再來五條或八條就是順子'],
    ]),
    explain: '剛剛亮出的「梅」不佔手牌位置，胡牌時還能算台。',
  },
]

const CALL_STEPS: Step[] = [
  {
    kind: 'table',
    prompt: '上家打出三萬，你可以「吃」成順子。請吃下它，並且保留四萬、五萬這兩張（之後來三萬或六萬都能用）。',
    deal: { dealer: 3, hand: hand('m1 m2 m4 m5 p1 p2 p3 p7 p8 p9 s2 s3 s4 E E N'), draws: hand('m3') },
    check: (action) => {
      if (action.type === 'pass') return '過掉就錯過了。這張三萬能讓你少缺一組面子。'
      if (action.type !== 'chow') return '這一步請按「吃」。'
      const using = action.using.join(' ')
      if (using === 'm1 m2') return null
      if (using === 'm4 m5') return '這樣會拆掉四萬、五萬，剩下一萬、二萬只能等三萬一種。'
      return '這樣用掉了四萬，剩下一萬和五萬接不起來。'
    },
    explain: '吃只能吃上家打出的牌。吃完亮在桌上叫「副露」，接著換你打一張。',
  },
  {
    kind: 'table',
    prompt: '對家打出紅中，你手上正好有兩張。要怎麼做？',
    deal: { dealer: 2, hand: hand('m2 m3 m5 p2 p3 p4 p7 p9 s1 s1 s5 s6 s9 Z Z N'), draws: hand('Z') },
    check: (action) =>
      action.type === 'pung' ? null : '三張紅中是刻子，胡牌時能算一台，有機會就碰下來。',
    explain: '手上兩張一樣的就能「碰」，不管是哪一家打的。碰比吃優先。',
  },
  {
    kind: 'table',
    prompt: '你摸到第四張九條。四張一樣可以「槓」。',
    deal: { hand: hand('m1 m2 m3 m6 m7 p2 p3 p4 p8 p8 s9 s9 s9 W W N'), draws: hand('s9'), replacements: hand('p5') },
    check: (action) => {
      if (action.type === 'kong') return null
      if (action.type === 'pass') return '這次先不要過。槓了之後能多摸一張。'
      return '先別打牌，四張九條可以按「槓」。'
    },
    explain:
      '自己摸齊四張是「暗槓」；手上三張、別人打出第四張是「明槓」；碰過之後又摸到第四張是「加槓」。槓完都從牌尾補一張。',
  },
  {
    kind: 'choice',
    prompt: '對家打出六條，你手上有四條、五條。可以怎麼做？',
    tiles: hand('s4 s5'),
    options: [
      { label: '可以吃', why: '吃只能吃「上家」打的牌，對家不算。' },
      { label: '可以碰', why: '碰需要手上有兩張一樣的六條。' },
      { label: '不能吃，只能吃上家打的牌' },
    ],
    explain: '不過如果這張剛好讓你胡牌，誰打的都可以胡。順位是胡、碰或槓、吃。',
  },
]

const WIN_STEPS: Step[] = [
  {
    kind: 'choice',
    prompt:
      '胡牌要五組面子加一對將眼。假設你已經吃碰出三組，手上剩 8 張（含胡的那張）。哪一副胡了？',
    options: [
      tiles('m1 m2 m4 p5 p5 p5 s8 s8', '一萬、二萬、四萬不是面子。'),
      tiles('m1 m2 m3 p5 p5 p5 s8 s8'),
      tiles('m1 m2 m3 p5 p5 p6 s8 s9', '找不到將眼以外的兩組面子：五筒、五筒、六筒不成組。'),
      tiles('m2 m3 m4 E S W N N', '東、南、西不能組成順子。'),
    ],
    explain: '一萬二萬三萬、三張五筒是兩組面子，兩張八條是將眼，加上副露的三組剛好五組一對。',
  },
  {
    kind: 'table',
    prompt: '打了一輪，你摸到北風，手牌湊齊了。自己摸到的胡牌叫「自摸」。',
    deal: {
      hand: hand('m1 m2 m3 p1 p2 p3 s1 s2 s3 E E E Z Z Z N'),
      draws: hand('F P S W N'),
      skip: 4,
    },
    check: (action) => {
      if (action.type === 'hu') return null
      if (action.type === 'pass') return '過掉就放棄這次自摸了。'
      return '你已經胡了，不用打牌，按「胡」。'
    },
    explain: '自摸時三家都要付你分數。',
  },
  {
    kind: 'table',
    prompt: '這次是上家打出你要的牌。別人打出的牌也能胡。',
    deal: { dealer: 3, hand: hand('m1 m2 m3 p4 p5 p6 s7 s8 s9 m5 m6 m7 Z Z p2 p3'), draws: hand('p1') },
    check: (action) => {
      if (action.type === 'hu') return null
      if (action.type === 'chow') return '這張能讓你直接胡牌，不要只拿來吃。'
      return '過掉之後會「過水」：到你下次摸牌前，都不能胡別人打的牌。'
    },
    explain: '打出這張牌的人叫「放槍」，只有他付分數。放棄胡牌就會進入過水。',
  },
]

/** 聽牌關的宣告題：打七萬聽三、六萬（兩面），打四萬只能聽六萬。 */
const DECLARE_HAND = hand('m1 m2 m3 m4 m5 p4 p5 p6 s7 s8 s9 Z Z Z E E')

const names = (codes: readonly Tile[]) => codes.map(tileName).join('、')

const READY_STEPS: Step[] = [
  {
    kind: 'choice',
    prompt: '差一張就能胡叫「聽牌」。假設你已經副露三組，手上剩這 7 張。你在聽哪幾張？',
    tiles: hand('m2 m3 p7 p7 p7 s5 s5'),
    options: [
      { label: '只有四萬', why: '二萬、三萬的前面還能接一萬。' },
      { label: '一萬、四萬' },
      { label: '一萬、五萬', why: '二萬、三萬接不到五萬。' },
      { label: '五條', why: '兩張五條是將眼，缺的是二萬三萬那一組。' },
    ],
    explain: '二萬三萬可以接一萬或四萬，這種叫兩面聽，比只聽一張好胡。',
  },
  {
    kind: 'table',
    prompt: '你摸到七萬，可以聽牌了。先按「聽牌」，再點兩下打出一張，選能聽最多牌的打法。',
    deal: { hand: DECLARE_HAND, draws: hand('m7') },
    check: (action) => {
      if (action.type !== 'declare-ready') {
        return '先按「聽牌」宣告，再打牌。宣告聽牌胡牌時多算台。'
      }
      if (action.tile === 'm7') return null
      const waits = waitingTiles(removeTiles([...DECLARE_HAND, 'm7'], [action.tile]))
      return `打${tileName(action.tile)}只聽${names(waits)}，聽的張數太少。`
    },
    explain: '打七萬後聽三萬、六萬。第一張就宣告，莊家叫「天聽」、閒家叫「地聽」，台數更多。',
  },
  {
    kind: 'choice',
    prompt: '宣告聽牌之後，輪到你時會怎樣？',
    options: [
      { label: '可以自由換聽', why: '宣告後手牌就鎖定了，不能換聽。' },
      { label: '摸到不能胡的牌就自動打出' },
      { label: '可以繼續吃碰', why: '宣告後不能吃碰；只有不改變聽牌的槓可以。' },
    ],
    explain: '只有能胡的時候遊戲才會停下來問你。',
  },
]

/** 台數題：答案與解說直接由引擎算，台數表改了這裡會跟著改。 */
function taiStep(prompt: string, scoring: ScoringHand, choices: number[], hint: string): ChoiceStep {
  const { items, tai } = scoreHand(scoring)!
  return {
    kind: 'choice',
    prompt,
    tiles: [...scoring.hand],
    melds: scoring.melds?.map((meld) => [...meld.tiles]),
    options: choices.map((choice) => ({
      label: `${choice} 台`,
      why: choice === tai ? undefined : `不是 ${choice} 台。${hint}`,
    })),
    explain: `${items.map((item) => `${item.name} ${item.tai} 台`).join('＋')}，共 ${tai} 台。`,
  }
}

const SOUTH = { seatWind: 'S', roundWind: 'E' } as const

const TAI_STEPS: Step[] = [
  taiStep(
    '胡牌的分數看「台」。沒有吃碰叫門清，自己摸到叫自摸。你門清自摸四萬，手上有三張紅中。你不是莊家，共幾台？',
    { ...SOUTH, hand: hand('m2 m3 m4 p3 p4 p5 s6 s7 s8 Z Z Z p7 p8 p9 s2 s2'), winningTile: 'm4', selfDraw: true },
    [2, 3, 4, 5],
    '門清加自摸同時成立時算 3 台（不是 1＋1）；中、發、白的刻子每組再加 1 台。',
  ),
  taiStep(
    '五組全是順子、沒有字牌和花、胡別人的牌而且不只聽一張，叫「平胡」。這副沒有吃碰，胡四萬，共幾台？',
    { ...SOUTH, hand: hand('m2 m3 m4 p2 p3 p4 p5 p6 p7 s3 s4 s5 s6 s7 s8 m9 m9'), winningTile: 'm4', selfDraw: false },
    [1, 2, 3, 5],
    '平胡是 2 台，另外沒有吃碰的門清再算 1 台。',
  ),
  taiStep(
    '全部是刻子叫「碰碰胡」。你碰過兩組，胡別人打的九萬，手上有三張青發。共幾台？（上排是手牌，下排是副露）',
    {
      ...SOUTH,
      hand: hand('m7 m7 m7 F F F m9 m9 m9 p2 p2'),
      winningTile: 'm9',
      selfDraw: false,
      melds: [
        { type: 'pung', tiles: hand('s3 s3 s3') },
        { type: 'pung', tiles: hand('p8 p8 p8') },
      ],
    },
    [4, 5, 8, 9],
    '碰碰胡 4 台、青發刻子 1 台；再看看自己摸成的刻子有幾組（暗刻）。靠胡別人那張湊成的刻子不算暗刻。',
  ),
  taiStep(
    '花牌每張 1 台，湊齊春夏秋冬再加 2 台。你亮了春夏秋冬，吃過一組，胡別人打的五條。共幾台？',
    {
      ...SOUTH,
      hand: hand('m2 m3 m4 p6 p7 p8 s3 s4 s5 m7 m8 m9 p1 p1'),
      winningTile: 's5',
      selfDraw: false,
      melds: [{ type: 'chow', tiles: hand('s6 s7 s8') }],
      flowers: ['h1', 'h2', 'h3', 'h4'],
    },
    [2, 4, 6, 8],
    '四張花各 1 台，成套另加 2 台。吃過牌就沒有門清，有花也不算平胡。',
  ),
  {
    kind: 'choice',
    prompt: '算錢：每次胡牌的分數是「底＋台數×每台」。底 100、每台 20，胡 3 台（與莊家無關），放槍者付多少？',
    options: [
      { label: '60 分', why: '這只算了台數，還要加底 100。' },
      { label: '160 分' },
      { label: '360 分', why: '每台是 20 分，不是把底乘上台數或加倍。' },
    ],
    explain: '100＋3×20＝160。自摸時三家各付一次；付款的一方或胡的人是莊家時，另外加莊家台與連莊台。',
  },
]

export const LESSONS: Lesson[] = [
  { id: 'tiles', title: '認牌', summary: '萬、筒、條、字牌、花牌與面子', steps: TILE_STEPS },
  { id: 'draw', title: '摸打', summary: '摸一張、打一張，花牌自動補', steps: DRAW_STEPS },
  { id: 'calls', title: '吃碰槓', summary: '叫別家的牌，湊成副露', steps: CALL_STEPS },
  { id: 'win', title: '胡牌', summary: '五組面子加一對將眼', steps: WIN_STEPS },
  { id: 'ready', title: '聽牌', summary: '差一張就胡，宣告聽牌', steps: READY_STEPS },
  { id: 'tai', title: '台數', summary: '胡牌值幾台、怎麼算錢', steps: TAI_STEPS },
]
