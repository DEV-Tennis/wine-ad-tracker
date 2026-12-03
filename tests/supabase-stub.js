(function(){
  const parents=[...Array(6)].map((_,i)=>({id:'p'+i,name:'Parent '+i,sort:i}));
  const brands=[...Array(20)].map((_,i)=>({id:'b'+i,name:'Brand '+i,parent_id:'p'+(i%6)}));
  const ads=[...Array(300)].map((_,i)=>({id:'a'+i,brand_id:'b'+(i%20),headline:(i%4==0?'Holiday gift sets, 25% Off':i%4==1?'Taste the estate in person':i%4==2?'New release: 2022 Reserve Pinot':'Join the wine club'),body:'A sample line of ad copy for preview number '+i+'. Free shipping on 6 bottles.',start_date:'2026-'+(i%3==0?'09':'11')+'-0'+(1+i%9),ad_types:[['brand','tasting','ecom'][i%3]],    seen_dates:['2026-11-'+String(1+i%28).padStart(2,'0')],status:'Active',ai_stars:1+i%5,creative_paths:['p'+i],tags:['Holiday','Sale / discount'],platforms:['Facebook']}));
  const tables={ads,brands,parent_companies:parents,tags:[{name:'Holiday',sort:0}],user_grades:[],user_tags:[],watchlist:[],saved_views:[]};
  const q=t=>{const o={select(){return o},eq(){return o},order(){return o},range(a,b){return Promise.resolve({data:(tables[t]||[]).slice(a,b+1),error:null})},
    maybeSingle(){return Promise.resolve({data:{id:'u1',email:'test@example.com',role:'admin',disabled:false},error:null})},
    upsert(){return o},insert(){return o},delete(){return o},update(){return o},single(){return Promise.resolve({data:{},error:null})}};return o};
  window.supabase={createClient:()=>({
    auth:{getSession:async()=>({data:{session:{user:{id:'u1',email:'test@example.com'}}}}),onAuthStateChange(){},signOut:async()=>{},
      mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal2',nextLevel:'aal2'}})}},
    from:q, storage:{from:()=>({createSignedUrls:async(ps)=>({data:ps.map(p=>{const h=(parseInt(p.slice(1))*47)%360;const svg=`<svg xmlns='http://www.w3.org/2000/svg' width='400' height='400'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='hsl(${h},45%,28%)'/><stop offset='1' stop-color='hsl(${(h+40)%360},50%,48%)'/></linearGradient></defs><rect width='400' height='400' fill='url(%23g)'/><text x='200' y='215' font-size='34' fill='white' text-anchor='middle' font-family='Georgia'>Ad creative</text></svg>`;return {path:p,signedUrl:'data:image/svg+xml;utf8,'+svg.replace(/#/g,'%23').replace(/</g,'%3C').replace(/>/g,'%3E')}}),error:null})})}})};
})();
