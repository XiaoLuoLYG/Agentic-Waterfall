// An editorial selection of open originals. No live popularity or tracking counters.
import {library} from './reader-library.mjs';

const features = [
  {
    id:'webb', title:'韦布镜头下的创生之柱', topic:'科学', source:'NASA',
    tags:['太空','星空','星云','韦布','望远镜','宇宙','天文','恒星','红外'],
    url:'https://science.nasa.gov/asset/webb/pillars-of-creation-nircam-image/',
    summary:'把视线移到尘柱边缘，鲜红的波纹来自年轻恒星喷出的物质。韦布的近红外相机穿透尘埃，拍到了这片恒星诞生地里的点点新星。',
    cover:'webb',credit:'NASA, ESA, CSA, STScI · J. DePasquale, A. Koekemoer, A. Pagan'
  },
  {
    id:'basketball', title:'球场边，如何拍清运动中的人？', topic:'摄影', source:'尼康',
    tags:['运动','体育','拍球','篮球','球赛','足球','抓拍','连拍','相机','对焦','快门','室内','摄影','拍照','孩子'],
    url:'https://www.nikonusa.com/learn-and-explore/c/tips-and-techniques/photographing-sports-indoors-and-out',
    summary:'球员冲向篮筐，焦点却留在身后的观众席。尼康从连续对焦和快门速度讲起，再看室内球馆的光线怎样影响镜头与感光度的选择。',
    cover:'basketball'
  },
  {
    id:'wave', title:'神奈川冲浪里，浪花背后的富士山', topic:'艺术', source:'大都会艺术博物馆',
    tags:['版画','画作','浮世绘','葛饰北斋','日本','海浪','富士山','美术','博物馆','绘画','构图'],
    url:'https://www.metmuseum.org/art/collection/search/45434',
    summary:'第一眼看到的是巨浪，仔细看才发现远处的富士山。葛饰北斋让近处的碎浪与雪峰彼此呼应，三艘小船被挤进浪尖下的空隙。',
    cover:'wave',credit:'葛饰北斋 · The Met, JP1847 · CC0'
  },
  {
    id:'earth', title:'人类第一次从月球轨道看见地出', topic:'科学', source:'NASA',
    tags:['地球','月球','太空','阿波罗','宇宙','天文','轨道','摄影','地出'],
    url:'https://science.nasa.gov/resource/apollo-8s-iconic-earthrise/',
    summary:'1968 年，阿波罗八号绕月飞行。灰色的月面上方，一颗蓝白色的星球从黑暗中升起。宇航员比尔·安德斯用彩色胶片留下了这一幕。',
    cover:'earth',credit:'NASA · Bill Anders · AS08-14-2383'
  },
  {
    id:'wheat', title:'梵高的麦田，风从哪边吹来？', topic:'艺术', source:'大都会艺术博物馆',
    tags:['梵高','油画','风景','麦田','绘画','美术','博物馆','画作','色彩','柏树'],
    url:'https://www.metmuseum.org/art/collection/search/436535',
    summary:'顺着麦穗弯曲的方向看，笔触一路从金黄的田野延伸到远山和云层。右侧的柏树向上生长，给这片流动的风景添了一道深色的竖线。',
    cover:'wheat',credit:'文森特·梵高 · The Met, 1993.132 · CC0'
  },
  {
    id:'flowers', title:'德加把肖像的主角放在了画面边缘', topic:'艺术', source:'大都会艺术博物馆',
    tags:['肖像','油画','德加','构图','鲜花','静物','绘画','美术','博物馆','画作'],
    url:'https://www.metmuseum.org/art/collection/search/436121',
    summary:'大束鲜花铺满画面中央，一位女士坐在桌旁，望向画外。看一看画家怎样分配花瓶、桌面与人物的空间，让一幅静物画也像一段对话。',
    cover:'flowers',credit:'埃德加·德加 · The Met · CC0'
  }
];

const covers={
  'lens-depth-of-field':'lens','transformer-temperature':'vector','responsive-breakpoints':'building',
  'agent-workflows':'chip','chinese-line-breaks':'shape','attention-triangle':'points',
  'colorbrewer-map-palettes':'colors','meteor-shower-radiant':'stars','train-panning':'train',
  'window-light-food':'cafe','wildlife-eye-focus':'bird','honeybee-dance':'bee','secondary-rainbow':'rainbow',
  'firefly-flash':'forest','saturn-edge-on':'saturn','blue-pure-water':'water','portrait-background':'camera'
};
const lead=['webb','basketball','wave','lens-depth-of-field','transformer-temperature','earth',
  'chinese-line-breaks','wheat','train-panning','honeybee-dance','agent-workflows','responsive-breakpoints'];
const priority=id=>lead.includes(id)?lead.indexOf(id):lead.length;
export const edition=[...features,...library.map(item=>({...item,cover:covers[item.id]}))]
  .sort((a,b)=>priority(a.id)-priority(b.id));
export const topics=['AI','科学','摄影','设计','艺术'];
