(function(){
  const parents=[...Array(6)].map((_,i)=>({id:'p'+i,name:'Parent '+i,sort:i}));
  const brands=[...Array(20)].map((_,i)=>({id:'b'+i,name:'Brand '+i,parent_id:'p'+(i%6)}));
  const ads=[...Array(300)].map((_,i)=>({id:'a'+i,brand_id:'b'+(i%20),headline:'Ad headline '+i,body:'Body copy '+i,ad_types:[['brand','tasting','ecom'][i%3]],tags:['Holiday'],
    seen_dates:['2026-11-'+String(1+i%28).padStart(2,'0')],status:'Active',ai_stars:1+i%5,creative_paths:[],platforms:['Facebook']}));
  const tables={ads,brands,parent_companies:parents,tags:[{name:'Holiday',sort:0}],user_grades:[],user_tags:[],watchlist:[],saved_views:[]};
  const q=t=>{const o={select(){return o},eq(){return o},order(){return o},range(a,b){return Promise.resolve({data:(tables[t]||[]).slice(a,b+1),error:null})},
    maybeSingle(){return Promise.resolve({data:{id:'u1',email:'test@example.com',role:'admin',disabled:false},error:null})},
    upsert(){return o},insert(){return o},delete(){return o},update(){return o},single(){return Promise.resolve({data:{},error:null})}};return o};
  window.supabase={createClient:()=>({
    auth:{getSession:async()=>({data:{session:{user:{id:'u1',email:'test@example.com'}}}}),onAuthStateChange(){},signOut:async()=>{},
      mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal2',nextLevel:'aal2'}})}},
    from:q, storage:{from:()=>({createSignedUrls:async()=>({data:[],error:null})})}})};
})();
