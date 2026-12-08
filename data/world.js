// Pet World 데이터 — 전설 펫 전신 스프라이트(4프레임) · 움직임 종류 · 서식지(land/water) · 액션 · 배경 지형
// 스프라이트/배경: KidQuest 전용으로 생성한 일러스트 (assets/world/*.webp)

export const WORLD_BG = { day: 'assets/world/day.webp', night: 'assets/world/night.webp', size: 1024 };

// mode: fly(하늘) · walk(걷기) · hop(깡총) · swim(물속) · waddle(뒤뚱)
// habitat: 'land' | 'water'
// fps: 프레임 속도 · h: 기준 키(배경 좌표 px) · idle: 멈춰 있을 때 프레임
export const SPRITES = {
  unicorn: { fw: 340, fh: 313, mode: 'fly', habitat: 'land', fps: 7, h: 150, skill: 'rainbow' },
  dragon: { fw: 340, fh: 264, mode: 'fly', habitat: 'land', fps: 7, h: 135, skill: 'fire' },
  phoenix: { fw: 340, fh: 302, mode: 'fly', habitat: 'land', fps: 8, h: 145, skill: 'flameRing' },
  eagle: { fw: 340, fh: 275, mode: 'fly', habitat: 'land', fps: 8, h: 140, skill: 'thunder' },
  owl: { fw: 340, fh: 290, mode: 'fly', habitat: 'land', fps: 7, h: 135, skill: 'magic' },
  butterfly: { fw: 340, fh: 315, mode: 'fly', habitat: 'land', fps: 11, h: 125, skill: 'bloom' },
  lion: { fw: 306, fh: 340, mode: 'walk', habitat: 'land', fps: 7, h: 165, idle: 1, skill: 'roar' },
  wolf: { fw: 340, fh: 337, mode: 'walk', habitat: 'land', fps: 7, h: 160, idle: 1, skill: 'howl' },
  polar: { fw: 279, fh: 340, mode: 'walk', habitat: 'land', fps: 6, h: 165, idle: 1, skill: 'aurora' },
  rabbit: { fw: 287, fh: 340, mode: 'hop', habitat: 'land', fps: 0, h: 150, idle: 0, skill: 'moonJump' },
  whale: { fw: 340, fh: 285, mode: 'swim', habitat: 'water', fps: 4, h: 135, skill: 'spout' },
  kraken: { fw: 340, fh: 309, mode: 'swim', habitat: 'water', fps: 4, h: 135, skill: 'bubbles' },
  tree: { fw: 315, fh: 340, mode: 'waddle', habitat: 'land', fps: 5, h: 170, idle: 1, skill: 'petals' }
};

// 펫별 고유 액션 목록 (아이들이 직접 디자인한 행동들)
export const PET_ACTIONS = {
  dragon: [
    { id: 'scorch', label: '주변 불지르기', emo: 'Fire' }
  ],
  lion: [
    { id: 'roar', label: '하울링', emo: 'Collision' },
    { id: 'throwMeat', label: '고기 던져 잡기', emo: 'Meat on bone' }
  ],
  phoenix: [
    { id: 'fireBreath', label: '입에서 불 뿜기', emo: 'Fire' }
  ],
  wolf: [
    { id: 'moonHowl', label: '밤에 달에서 하울링', emo: 'Crescent moon' },
    { id: 'huntMeat', label: '낮에 고기 잡아먹기', emo: 'Meat on bone' }
  ],
  butterfly: [
    { id: 'bloomRoses', label: '주변에 장미 피우기', emo: 'Cherry blossom' }
  ],
  eagle: [
    { id: 'eatSeeds', label: '씨앗 주워 먹기', emo: 'Chestnut' },
    { id: 'fierceFlight', label: '매섭게 날아다니기', emo: 'High voltage' }
  ],
  unicorn: [
    { id: 'hornRainbow', label: '뿔에서 무지개 쏘기', emo: 'Rainbow' }
  ],
  tree: [
    { id: 'starBlossom', label: '별꽃 휘날리기', emo: 'Cherry blossom' },
    { id: 'dropSeeds', label: '씨앗 떨어뜨리기', emo: 'Chestnut' }
  ],
  rabbit: [
    { id: 'moonMochi', label: '달에 가서 떡 찧기', emo: 'Crescent moon' },
    { id: 'dayHop', label: '낮에 깡총 뛰기', emo: 'Sparkles' }
  ],
  owl: [
    { id: 'readBook', label: '낮에 책 읽기', emo: 'Open book' },
    { id: 'owlEatSeeds', label: '밤에 씨앗 먹기', emo: 'Chestnut' },
    { id: 'backseat', label: '날아다니며 훈수두기', emo: 'Speech balloon' }
  ],
  polar: [
    { id: 'arcticZone', label: '주변 북극 만들기', emo: 'Snowflake' },
    { id: 'buildIgloo', label: '이글루 만들기', emo: 'Snowman' }
  ],
  whale: [
    { id: 'plankton', label: '플랑크톤 먹이 주기', emo: 'Sparkles' },
    { id: 'waterSpout', label: '물 숨쉬며 뿜기', emo: 'Water wave' }
  ],
  kraken: [
    { id: 'waterRing', label: '물고리 타고 다니기', emo: 'Bubbles' },
    { id: 'treasure', label: '보물 지키고 좋아하기', emo: 'Gem stone' }
  ]
};

// 배경 지형 (1024 기준)
export const TERRAIN = {
  ground: { x0: 110, x1: 980, y0: 605, y1: 935 },
  sky: { x0: 150, x1: 880, y0: 150, y1: 440 },
  pond: { cx: 160, cy: 768, rx: 118, ry: 36 },
  water: { x0: 120, x1: 904, y0: 210, y1: 830 }
};
export function onGround(x, y) {
  const g = TERRAIN.ground;
  if (x < g.x0 || x > g.x1 || y < g.y0 || y > g.y1) return false;
  if (x < 440 && y > 615 && y < 885) return false; // 연못·돌
  if (x < 330 && y >= 870) return false; // 왼쪽 아래 꽃밭
  return true;
}
export function inPond(x, y) {
  const p = TERRAIN.pond;
  return ((x - p.cx) / p.rx) ** 2 + ((y - p.cy) / p.ry) ** 2 <= 1;
}
