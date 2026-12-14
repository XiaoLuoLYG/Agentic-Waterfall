// An inspectable illustration. No account data, inference service or analytics.
(() => {
  const ui = {
    title:['谁决定你接下来看到什么？','Who decides what you see next?'],
    subtitle:['试着改一句话，看看同一批内容如何重新排序，哪些观点回到了你的信息流。',
      'Change one instruction. See which perspectives return to your feed from the same pool of articles.'],
    paper:['论文 ↗','Paper ↗'], data:['数据集 ↗','Dataset ↗'], demo:['打开 Demo ↗','Open demo ↗'],
    synthetic:['合成示例 · 规则排序','Scripted example'], directions:['给信息流一句话','Steer your feed'],
    before:['原来的推荐','Original feed'], after:['现在的推荐','Updated feed'],
    hint:['点击卡片看排序原因','Select a card to inspect its rank'],
    reset:['重置本轮','Reset view'], all:['重置全部 ↺','Start over ↺'],
    algorithm:['排序方法','Ranking policy'],
    method:['方法与边界 ↗','How it works ↗'], export:['下载本次样例 ↓','Save example ↓'],
    scene:['选择场景','Choose a topic'], close:['关闭','Close'],
    angles:['覆盖视角','Perspectives'], fresh:['新进前五','New items'], kept:['保留条目','Retained'],
    back:['恢复原先的偏好','Restore my original preferences'],
    labels:[['优势视角','问题视角','替代视角'],['Benefits','Concerns','Alternatives']],
    prior:[['原偏好：看优点 ⇄','原偏好：看问题 ⇄'],['Prior: benefits ⇄','Prior: concerns ⇄']],
    instructions:[
      ['这些合成卡片只用来解释推荐控制。所有操作都在本页完成，无需账号，也不会修改真实信息流。',
       '每个场景有 12 张卡片。原偏好决定起始的五张。切换原偏好，可以从相反的方向出发。选择聚焦或拓宽后，页面按预设的视角顺序，从各组依次取卡。在“按当前指令”下，恢复会回到原始五张。换成“始终混排”再选聚焦，就能看到内容看似多样，用户却无法改变它。',
       '视角数按颜色类别去重。新增和保留都按卡片身份计算。排序变化不会算作新增。这些数字仅描述当前示例，不能证明用户满意或信息茧房已经消除。'],
      ['All cards are fictional. The example runs here without an account, and leaves your real feed untouched.',
       'Each topic has 12 cards. Switch the prior to start from the opposite position. A preset sequence of perspectives selects the next card from each group. In Follow request, Restore brings back the original five. Try Fixed mix and request a single viewpoint. Diversity can be high even when you have no control.',
       'Colors mark distinct perspectives. New and retained counts compare card IDs, ignoring reorderings. These counts describe the example only. They do not measure satisfaction or real-world filter bubbles.']
    ]
  };
  const topics=[
    {
      name:['相机选购','Buying a camera'],
      commands:[['只看这款相机的优点','也看看缺点和替代品','只看这款相机的问题'],
                ['Focus on its strengths','Include drawbacks and alternatives','Focus on its drawbacks']],
      cards:[
        ['这款相机的三大亮点','Three reasons to consider it','器材志','Gear'],
        ['夜景实拍中的细节','Detail in low light','摄影室','Studio'],
        ['追焦如何抓住运动瞬间','Tracking a moving subject','看台边','Sideline'],
        ['新手也能用好的操控','Controls for beginners','入门课','Basics'],
        ['旅行轻装的拍摄体验','Traveling light','随行记','Travel'],
        ['续航和重量的取舍','Weight versus battery life','实测室','Lab'],
        ['暗光下容易丢焦吗','Missed focus after dark','拍摄记','Field'],
        ['镜头升级的隐藏成本','The cost of upgrading lenses','预算表','Budget'],
        ['长时间录像的局限','Limits on long recordings','视频课','Video'],
        ['哪些人不适合买这款','Who might want to skip it','选购志','Review'],
        ['同价位的两款替代机型','Two similarly priced options','比一比','Compare'],
        ['租机试拍还是直接买','Rent it before buying?','器材库','Rental']
      ]
    },
    {
      name:['城市通勤','City travel'],
      commands:[['只看骑车通勤的好处','也看看难处和其他走法','只看骑车通勤的难处'],
                ['Focus on cycling benefits','Include challenges and other routes','Focus on cycling challenges']],
      cards:[
        ['沿河骑行少绕路','Shortcuts by the river','路书','Routes'],['省下等车时间','Skipping the wait','通勤记','Commute'],
        ['下班顺道去公园','A park on the way home','城市志','City'],['一周通勤开销','Weekly savings','账本','Budget'],
        ['打通最后一公里','The final mile','街区报','Local'],['雨天通勤怎么办','Rainy mornings','天气记','Weather'],
        ['写字楼附近难停车','Parking near the office','路口','Streets'],['长上坡的挑战','The uphill stretch','骑行社','Cycling'],
        ['冬季骑行的额外装备','Winter equipment','四季','Seasons'],['随身行李放哪里','Carrying a bag','装备志','Kit'],
        ['地铁换乘的时间成本','A metro connection','换乘站','Transit'],['步行加公交的路线','Walk and take a bus','街区报','Local']
      ]
    },
    {
      name:['技术选型','Tech choice'],
      commands:[['只看本地部署的好处','也看看负担和其他方案','只看本地部署的负担'],
                ['Focus on local hosting benefits','Include costs and alternatives','Focus on local hosting costs']],
      cards:[
        ['离线也能继续工作','Working offline','开发志','Dev'],['掌握自己的更新节奏','Control upgrade timing','版本记','Builds'],
        ['减少网络等待','Less network latency','实验室','Lab'],['灵活安排算力','Scheduling compute','机房','Ops'],
        ['自定义开发环境','A custom environment','工作台','Tools'],['设备投入如何估算','Hardware costs','预算表','Budget'],
        ['维护工作量有多大','Maintenance effort','值班记','Ops'],['扩容要等多久','Waiting for capacity','计算站','Compute'],
        ['闲时的资源浪费','Idle resources','能耗表','Energy'],['备份带来的开销','The cost of backups','存储志','Storage'],
        ['按需使用托管服务','Managed hosting on demand','工具箱','Toolbox'],['混合部署的适用场景','When to go hybrid','架构图','Design']
      ]
    }
  ];
  const color=['#f56c19','#2278ee','#009e91'];
  const $=id=>document.getElementById(id);
  const el=(name,text)=>{const x=document.createElement(name);if(text!=null)x.textContent=text;return x;};
  let language=0,scene=0,prior=0,mode=1,policy=0;
  const word=key=>ui[key][language];
  const local=(zh,en)=>language?en:zh;
  const angle=id=>id<5?0:id<10?1:2;
  const groups=[[0,1,2,3,4],[5,6,7,8,9],[10,11]];
  function before(){return groups[prior];}
  function after(){
    if(policy===1)return [0,5,10,6,11];
    if(policy===2||mode===3)return before();
    if(mode===0||mode===2)return groups[mode/2];
    return [0,5,10,6,11];
  }
  function show(title,paragraphs){
    $('detailTitle').textContent=title;
    $('body').replaceChildren(...paragraphs.map(p=>el('p',p)));
    $('detail').showModal();
  }
  function cards(where,ids){
    return ids.map((id,index)=>{
      const card=topics[scene].cards[id];
      const li=el('li'),button=el('button'),label=el('strong');
      button.type='button';button.className='card';button.style.setProperty('--tone',color[angle(id)]);
      label.append(el('b',String(index+1)+'.'),el('span',card[language]));
      button.append(label,el('small',card[2+language]));
      button.setAttribute('aria-label',[index+1,card[language],word('labels')[angle(id)],card[2+language]].join(' · '));
      button.onclick=()=>{
        const a=before().indexOf(id)+1,b=after().indexOf(id)+1;
        const reason=where==='before'?local('起始列表按原偏好选取同一视角的五张卡片。','The starting list takes five cards matching your prior.'):
          policy===1?local('始终混排不读取指令。即使你要求聚焦，结果也会覆盖三个视角。','Fixed mix ignores your request, even if you ask to focus on one perspective.'):
          policy===2?local('沿用原偏好不读取新指令，当前五条保持不变。','The prior-only policy ignores new requests and keeps the original five cards.'):
          mode===1?local('拓宽会依次补入优点、问题、替代方案、问题和替代方案。原来的偏好仍可恢复。','Broaden selects a benefit, concern, alternative, concern and alternative in that order. Your prior is preserved.'):
          mode===3?local('恢复会取回当前原偏好对应的五张卡片。','Restore uses the five original cards for this prior.'):
          local('聚焦只从你选的视角中取卡，按预设顺序显示。','Focus draws only from the selected perspective in a fixed order.');
        show(card[language],[word('labels')[angle(id)]+' · '+card[2+language],
          local('原排名 '+(a||'未入榜')+' → 现排名 '+(b||'未入榜'),'Original '+(a||'unranked')+' → Now '+(b||'unranked')),reason,word('synthetic')]);
      };
      li.append(button);return li;
    });
  }
  function draw(){
    const a=before(),b=after();
    $('policy').selectedIndex=policy;
    $('prior').textContent=word('prior')[prior];
    $('prior').setAttribute('aria-label',word('prior')[prior]+local('，点击切换','; switch prior'));
    $('before').replaceChildren(...cards('before',a));$('after').replaceChildren(...cards('after',b));
    const kept=b.filter(id=>a.includes(id)).length;
    $('figures').replaceChildren(...[[new Set(b.map(angle)).size+'/3','angles'],[5-kept,'fresh'],[kept,'kept']].map(([value,key])=>{
      const s=el('div');s.className='stat';s.append(el('strong',value),el('small',word(key)));return s;
    }));
    $('options').querySelectorAll('input').forEach((input,i)=>{input.checked=i===mode;});
  }
  function render(){
    document.documentElement.lang=local('zh-CN','en');
    document.title='Agentic Waterfall · '+local('用户控制实验','Feed controls');
    document.querySelectorAll('[data-word]').forEach(x=>{x.textContent=word(x.dataset.word);});
    $('lang').textContent=local('EN','中文');
    $('lang').setAttribute('aria-label',local('English','中文'));
    document.querySelector('.close').setAttribute('aria-label',word('close'));
    $('scene').setAttribute('aria-label',word('scene'));
    $('scene').replaceChildren(...topics.map((topic,i)=>new Option(topic.name[language],i)));
    $('scene').value=String(scene);
    $('policy').setAttribute('aria-label',word('algorithm'));
    $('policy').replaceChildren(...local(['按当前指令','对照 · 始终混排','对照 · 沿用原偏好'],['Follow request','Fixed mix','Previous only']).map((s,i)=>new Option(s,i)));
    $('legend').replaceChildren(...word('labels').map((name,i)=>{
      const s=el('span'),icon=el('i');icon.style.setProperty('--tone',color[i]);s.append(icon,name);return s;
    }));
    $('options').replaceChildren(...[...topics[scene].commands[language],word('back')].map((text,i)=>{
      const label=el('label'),input=el('input');input.type='radio';input.name='direction';input.value=i;
      input.onchange=()=>{mode=i;draw();};label.append(input,text);return label;
    }));
    draw();
  }
  $('scene').onchange=event=>{scene=Number(event.target.value);prior=0;mode=1;render();};
  $('policy').onchange=event=>{policy=Number(event.target.value);draw();};
  $('lang').onclick=()=>{language=1-language;render();};
  $('prior').onclick=()=>{prior=1-prior;draw();};
  $('reset').onclick=()=>{mode=3;policy=0;draw();};
  $('all').onclick=()=>{scene=0;prior=0;mode=1;policy=0;render();};
  $('method').onclick=$('about').onclick=()=>show(word('method').replace(' ↗',''),word('instructions'));
  $('export').onclick=()=>{
    const example={type:'synthetic-rule-example',topic:topics[scene].name[language],prior:word('prior')[prior],
      policy:$('policy').selectedOptions[0].textContent,requested:mode===3?word('back'):topics[scene].commands[language][mode],before:before(),after:after(),
      catalog:topics[scene].cards.map((c,id)=>({id,title:c[language],source:c[language+2],angle:word('labels')[angle(id)]}))};
    const url=URL.createObjectURL(new Blob([JSON.stringify(example,null,2)],{type:'application/json'}));
    const link=el('a');link.href=url;link.download='waterfall-example.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
  if(location.protocol==='file:')$('demo').href='https://agentic-waterfall-research.scofieldlyg.chatgpt.site';
  render();
})();
