export function chooseColumn(columns) {
  const visible=columns.every(column=>column.getClientRects().length>0);
  const sizes=columns.map(column=>visible?column.offsetHeight:column.querySelectorAll('.feed-item').length);
  return sizes[0]<=sizes[1]?0:1;
}

export function interleaveBySource(items,sourceOf=item=>item?.source||''){
  const list=Array.isArray(items)?items:[];
  const groups=[],index=new Map();
  for(const item of list){
    const source=sourceOf(item)||'';
    let bucket=index.get(source);
    if(!bucket){bucket=[];groups.push(bucket);index.set(source,bucket);}
    bucket.push(item);
  }
  const total=list.length,slots=new Array(total);
  for(const bucket of groups.slice().sort((a,b)=>b.length-a.length)){
    const empties=[];
    for(let i=0;i<total;i++)if(slots[i]===undefined)empties.push(i);
    const holes=empties.length-bucket.length,groupsNeeded=holes+1,base=Math.floor(bucket.length/groupsNeeded),extra=bucket.length%groupsNeeded;
    let item=0,cursor=0;
    for(let group=0;group<groupsNeeded;group++){
      const size=base+(Math.floor((group+1)*extra/groupsNeeded)>Math.floor(group*extra/groupsNeeded)?1:0);
      for(let step=0;step<size;step++)slots[empties[cursor++]]=bucket[item++];
      if(group<groupsNeeded-1)cursor++;
    }
  }
  return slots.filter(item=>item!==undefined);
}

export function spreadAcrossColumns(columns,tokens,sourceOf=token=>token?.source||''){
  const groups=[],index=new Map();
  for(const token of tokens){
    const source=sourceOf(token)||'';
    let bucket=index.get(source);
    if(!bucket){bucket=[];groups.push(bucket);index.set(source,bucket);}
    bucket.push(token);
  }
  const buckets=columns.map(()=>[]);
  groups.forEach(bucket=>bucket.forEach((token,i)=>buckets[i%columns.length].push(token)));
  return buckets.map(bucket=>interleaveBySource(bucket,sourceOf));
}
