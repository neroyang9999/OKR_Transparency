import React,{useState,useEffect,useLayoutEffect,useRef} from 'react'
import {Bootstrap,current,periods as savedQuarters,load,send,saveDraft} from './client'
import {CheckCircle2,TriangleAlert,X,MessageSquareText} from 'lucide-react'
import {Studio,Overlay,useScope} from './views.jsx'
import {Local,routeMap} from './local'
import {AppShell} from '@/components/app-shell'
import {allowsOkrEdits,allowsProgressUpdates} from '@/lib/period-stages'
import {Archive} from './Archive'

import Engineering from './Engineering'
import Team from './Team'
import MyActions from './MyActions'
import MapView from './MapView'
import {Statistics,SearchPage} from './Secondary'

import Planner from './Planner'
import Monthly from './Monthly.jsx'
import {QuarterControl} from './Quarter.jsx'
import {canConfirm,confirmChange,kindLabel,initialPeriod,newQuarter,periodKey,periodName,memberTeams,teamMembers,storageKey,admin,months,byId,saveReports,project,validate,canWrite,leads,scopeTeam,needsTeam,normalize,clean} from './model.mjs'
const baseFilter={q:'',org:'',owner:'',group:'',status:'all'}
function readView(key){
  try{return JSON.parse(sessionStorage.getItem(key)||localStorage.getItem(key)||'{}')||{}}
  catch{return {}}
}
// Older issues remain actionable without creating a KR or report in the new quarter.
function priorOpen(periods,period,db,month,actor,teams){
  const result=[],resolved=new Set()
  for(const id of periods.filter(q=>q<=period).sort().reverse()){
    const data=id===period?db:load(id)
    if(!data||data.archive)continue
    for(const e of data.events)if(e.resolvedPrior&&(id!==period||e.month<=month))resolved.add(e.resolvedPrior)
    if(id===period)continue
    const snapshot=project(data,3)
    for(const g of [...snapshot.rows,...snapshot.personalRows]){
      const past={...g,stage:'closing'}
      if(!canConfirm(past,teams,actor)&&!canWrite(past,actor))continue
      for(const issue of g.issues){
        const key=[id,data.generation||0,issue.id].join('/')
        if(!resolved.has(key))result.push({key,period:id,issue,g,mayResolve:canConfirm(past,teams,actor)})
      }
    }
  }
  return result
}
function App(){
  const [temporary,setTemporary]=useState(false)
  const [periods,setPeriods]=useState(savedQuarters)
  const catalog=current().catalog
  const [db,setDb]=useState(()=>load(current().period))
  const period=db.period||initialPeriod
  const dataKey=periodKey(period)
  const periodLabel=periodName(period)
  const calendarMonth=n=>3*(Number(period.at(-1))-1)+n
  const viewKey=dataKey+'.view.'+current().actor
  const [initial]=useState(()=>{
    const q=new URLSearchParams(location.search),prev=readView(viewKey)
    const setup=location.pathname==='/my/setup'
    const page=Object.keys(routeMap).find(k=>routeMap[k]===location.pathname)||'my'
    const n=Number(q.get("month"))-calendarMonth(1)+1
    const month=months.includes(n)?n:project(db,3).latestMonth
    const v=project(db,month)
    const preferred=v.teams.filter(t=>t.id!=='eng'&&t.lead===current().actor)
    const previous=byId(v.teams,prev.unit)
    const team=v.teams.find(t=>[t.id,t.name].includes(q.get("team")))||
      (current().isAdmin||preferred.includes(previous)?previous:null)||preferred[0]||memberTeams(v,current().actor)[0]||v.teams.find(t=>t.parent==='eng')
    return {...prev,setup,page,unit:team?.id,month,english:q.get("lang")==="en",
      filters:{master:{...baseFilter,org:q.get('group')||''},team:baseFilter,map:{mapTeam:q.get('team')?team?.id:'',personalScope:q.has('scope')?q.get('scope')==='team':undefined},my:{...baseFilter,recent:q.get('sort')==='recent',actionTab:q.get('view')||({fill:'followup',review:'draftPlans'})[q.get('filter')]||prev.filters?.my?.actionTab}},
      statsTeam:q.get('team')?team?.id:'',search:{q:q.get('q')||'',kind:q.get('type')||'',health:q.get('confidence')||'',status:q.get('status')||'',team:q.get('team')?team?.id:''},
      detail:q.get('detail')||q.get('edit'),editing:q.has('edit'),tab:q.get('tab')==='monthly'||q.has('month')?'monthly':'plan'}
  })
  const [planning,setPlanning]=useState(()=>{
    if(!initial.setup||!allowsOkrEdits(db.stage))return null
    const v=project(db,initial.month)
    const units=memberTeams(v,current().actor).filter(t=>teamMembers(v,t.id).includes(current().actor))
    const unit=byId(units,initial.unit)||units[0]
    return unit?{unit:unit.id,personal:true}:null
  })
  const [page,setPage]=useState(initial.page||'master')
  const [unit,setUnit]=useState(initial.unit||db.startTeams?.find(t=>t.parent==='eng')?.id||'hw')
  const [month,setMonth]=useState(initial.month||(db.archive?3:project(db,3).latestMonth))
  const [actor,setActor]=useState(current().actor)
  const [modal,setModal]=useState(()=>initial.detail&&byId(project(db,initial.month).all,initial.detail)?{kind:initial.editing?'quick':'detail',id:initial.detail}:null)
  const [toast,setToast]=useState(null)
  const [filters,setFilters]=useState(initial.filters||{master:baseFilter,team:baseFilter})
  const [tab,setTab]=useState(initial.tab||'plan')
  const [meeting,setMeeting]=useState(false)
  const switchingRef=useRef(false)
  const [switching,setSwitching]=useState(false)
  const [activeEditor,setActiveEditor]=useState(null)
  const [english,setEnglish]=useState(!!initial.english)
  useEffect(()=>{document.title=periodLabel+' · Team OKR'+(current().simulated?' · 本地预览':'')},[periodLabel])
  const monthLabel=n=>english?['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][calendarMonth(n)-1]:calendarMonth(n)+' 月'
  const [statsTeam,setStatsTeam]=useState(initial.statsTeam||'')
  const [search,setSearch]=useState(initial.search||{})
  useLayoutEffect(()=>{
    history.scrollRestoration='manual'
    window.scrollTo(0,initial.scrollY||0)
  },[initial])
  useEffect(()=>{
    function remember(){
      const value=JSON.stringify({page,planning,unit,month,actor,filters,tab,english,statsTeam,search,scrollY:window.scrollY})
      // Refresh this tab independently. A newly opened file uses the last active view.
      try{sessionStorage.setItem(viewKey,value)}catch{}
      try{localStorage.setItem(viewKey,value)}catch{}
    }
    remember()
    window.addEventListener('scrollend',remember)
    window.addEventListener('pagehide',remember)
    return ()=>{
      window.removeEventListener('scrollend',remember)
      window.removeEventListener('pagehide',remember)
    }
  },[viewKey,page,planning,unit,month,actor,filters,tab,english,statsTeam,search])
  const [buffer,setBuffer]=useState({})
  const timer=useRef()
  const editScope=JSON.stringify([period,page,unit,actor,month,tab,meeting,!!planning,filters[page]?.status,filters[page]?.actionTab])
  const editing=activeEditor?.scope===editScope?activeEditor.id:''
  const setEditing=id=>setActiveEditor(id?{id,scope:editScope}:null)
  const view=project(db,month,page==='my'?actor:undefined)
  const now=new Date()
  const inQuarter=now.getFullYear()+'-q'+(1+Math.floor(now.getMonth()/3))===period
  const latestMonth=Math.max(view.latestMonth,inQuarter?now.getMonth()%3+1:1)
  if(['master','team','my'].includes(page)&&tab==='plan'&&!meeting&&!modal&&!planning&&!editing&&month<latestMonth)setMonth(latestMonth)
  const {teams,rows}=view
  const enabled=new Set(current().people)
  for(const t of teams)if(t.members)t.members=t.members.filter(n=>enabled.has(n))
  const personalRows=view.personalRows.filter(g=>g.owner===actor)
  const all=view.all
  const memberUnits=memberTeams(view,actor).filter(t=>teamMembers(view,t.id).includes(actor))
  const manager=current().isAdmin
  const canPlan=manager||db.supervisor
  const editable=allowsOkrEdits(db.stage)
  const reportable=allowsProgressUpdates(db.stage)
  const phaseLabel=(english?{setting:'Setting',active:'In progress',closing:'Closing',locked:'Archived'}:{setting:'制定中',active:'进行中',closing:'收尾中',locked:'已归档'})[db.stage]
  async function advance(to){
    const stage=typeof to==='string'?to:({setting:'active',active:'closing',closing:'locked'})[db.stage]
    if(!canPlan||!stage||db.archive)return
    const prior=periods.find(id=>id!==period&&load(id)?.stage==='active')
    const otherDrafts=Object.values(current().drafts).filter(d=>d.body&&Object.keys(d.body).length).length
    const msg=stage==='active'?(prior?periodName(prior)+' 将同步转入收尾。':'')+'确认开始执行？':
      stage==='closing'?'进入收尾后冻结计划，保留进展补录。确认继续？':'归档后只读。未发布的内容会保留为只读草稿。确认归档？'
    if(english?!confirm((otherDrafts?otherDrafts+' drafts will be retained. ':'')+(stage==='active'?'Start this quarter and close the previous active quarter for planning?':stage==='closing'?'Allow progress updates only?':'Lock this quarter?')):!confirm((otherDrafts?'当前可见 '+otherDrafts+' 份草稿。':'')+msg))return
    if(await mutate({type:'phase',to:stage})){setPlanning(null);setModal(null);notify('季度状态已更新')}
  }
  const home=teams.find(t=>leads(teams,actor,t.id)&&leads(project(db,3).teams,actor,t.id))
  const team=byId(teams,unit)||byId(teams,byId(view.orgTeams,unit)?.mergedInto)
  const tl=leads(teams,actor,unit)&&leads(project(db,3).teams,actor,unit)
  const master=page==='master'
  const people=current().people.filter(n=>n!==admin)
  const draftKey=dataKey+'.draft.'+(db.generation||0)+'.'+month+'.'+actor
  const drafts=buffer[draftKey]||current().drafts['progress:'+month]?.body||{}

  function setDrafts(next){
    if(switchingRef.current||period!==current().period)return
    const value=typeof next==='function'?next(drafts):next
    setBuffer(prev=>({...prev,[draftKey]:value}))
    saveDraft('progress',unit,month,value).catch(e=>notify(e.message,true))
  }
  function notify(text,error=false){
    clearTimeout(timer.current)
    setToast({text,error})
    timer.current=setTimeout(()=>setToast(null),error?6000:3600)
  }
  function setFilter(patch){
    setFilters(prev=>({...prev,[page]:{...baseFilter,...prev[page],...patch}}))
  }
  const lastRoute=useRef('')
  useEffect(()=>{
    const q=new URLSearchParams({period})
    if(english)q.set('lang','en')
    if(page==='team'&&team)q.set("team",team.name)
    if(page==='map'){if(filters.map?.mapTeam)q.set('team',filters.map.mapTeam);if(filters.map?.personalScope!=null)q.set('scope',filters.map.personalScope?'team':'engineering')}
    if(page==='stats'&&statsTeam)q.set('team',statsTeam)
    if(page==='my'&&filters.my?.recent)q.set('sort','recent')
    if(page==='my'&&filters.my?.actionTab)q.set('view',filters.my.actionTab)
    if(page==='search'){if(search.q)q.set('q',search.q);if(search.team)q.set('team',search.team);if(search.kind)q.set('type',search.kind);if(search.health)q.set('confidence',search.health);if(search.status)q.set('status',search.status)}
    if(page==='master'&&filters.master?.org)q.set('group',filters.master.org)
    if(tab==='monthly'||['stats','search','map'].includes(page)){q.set("tab","monthly");q.set("month",String(calendarMonth(month)))}
    if(modal?.kind==="detail"||modal?.kind==="quick")q.set(modal.kind==="detail"?"detail":"edit",modal.id)
    if(planning?.personal)q.set('team',planning.unit)
    const next=(planning?.personal?'/my/setup':routeMap[page])+'?'+q
    const key=[page,period,planning?.personal,page==='team'?unit:'',modal?.kind==='detail'?modal.id:''].join('/')
    if(location.pathname+location.search!==next)history[lastRoute.current&&lastRoute.current!==key?'pushState':'replaceState'](null,'',next)
    lastRoute.current=key
    document.documentElement.setAttribute("lang",english?'en':'zh-CN')
  },[page,unit,period,month,english,tab,filters,search,statsTeam,modal,planning])
  useEffect(()=>{
    function back(){location.reload()}
    window.addEventListener('popstate',back)

    return ()=>window.removeEventListener('popstate',back)
  },[])
  function chooseTeam(id){
    setUnit(id)
    setFilters(prev=>({...prev,team:baseFilter}))
  }
  function go(dest=page,options={}){
    setEditing('')
    setTab(options.monthly||options.status||tab==='monthly'||['stats','map','search'].includes(page)?'monthly':'plan')
    if(dest==='search')setFilters(prev=>({...prev,search:{...baseFilter,archiveRecord:options.record||''}}))
    if(dest==='team'&&options.team){
      chooseTeam(options.team)
      if(options.status)setFilters(prev=>({...prev,team:{...baseFilter,status:options.status}}))
    }
    if(dest==='master'&&options.org!==undefined){
      setTab(options.status||tab==='monthly'||['stats','search','map'].includes(page)?'monthly':'plan')
      setFilters(prev=>({...prev,master:{...baseFilter,org:options.org,status:options.status||'all'}}))
    }
    setPlanning(null);setMeeting(false);setPage(dest);setModal(null)
    window.scrollTo(0,0)
  }
  async function switchActor(a){
    if(!current().simulated||switchingRef.current)return
    try{await send({type:'login',period,name:a})}catch(e){notify(e.message,true);return}
    refresh();setBuffer({})
    setActor(a)
    setModal(null);setTab('plan');setStatsTeam('');setSearch({})
    setFilters({master:baseFilter,team:baseFilter})
    const lead=teams.find(t=>leads(teams,a,t.id))
    const personal=rows.find(g=>canWrite(g,a)&&scopeTeam(g)!=='waiting'&&g.team!=='eng')
    const anyTerm=months.flatMap(m=>project(db,m).teams).find(t=>t.lead===a&&t.id!=='eng')
    const suggested=rows.find(g=>canWrite(g,a)&&needsTeam(g))?.suggest
    const dest=a===admin||a===byId(teams,'eng')?.lead?teams.find(t=>t.parent==='eng')?.id:lead?.id||anyTerm?.id||personal?.team||suggested||memberTeams(view,a)[0]?.id||'eng'
    setUnit(dest)
    go(a===admin||byId(teams,'eng')?.lead===a?'master':lead?'team':'my')
  }
  async function switchQuarter(id,create=false){
    if(switchingRef.current)return
    switchingRef.current=true
    setSwitching(true)
    try{await loadQuarter(id,create)}
    finally{switchingRef.current=false;setSwitching(false)}
  }
  async function loadQuarter(id,create){
    const info=current().calendar.periods.find(p=>p.id===id)
    if(!create&&info?.source!=='workspace'){
      if(!info)return
      const path=routeMap[page]
      const q=new URLSearchParams({period:id})
      if(english)q.set('lang','en')
      if(path==='/search'){if(search.q)q.set('q',search.q);if(search.kind&&search.kind!=='unset')q.set('type',search.kind);if(search.health&&search.health!=='unset')q.set('confidence',search.health)}
      const unitId=page==='stats'?statsTeam:page==='search'?search.team:page==='team'?unit:''
      const previous=byId(teams,unitId)
      if(previous&&path!=='/engineering')q.set('team',previous.name)
      location.assign(path+'?'+q)
      await new Promise(resolve=>window.addEventListener('pagehide',resolve,{once:true}))
      return
    }
    if(create&&!canPlan)return
    try{
      let target=load(id)
      if(create){
        if(target){setPeriods(savedQuarters());notify('这个季度已经存在，请直接切换',true);return}
        if(id<=Object.keys(catalog).filter(q=>catalog[q].archive).sort().at(-1)){notify('历史季度保留只读',true);return}
        await send({type:'create',id,actor,period,month})
        setPeriods(savedQuarters())
      }else{await send({type:'load',period:id})}
      target=load(id)
      if(!target||current().period!==id)throw Error('季度未同步，请重试')
      sessionStorage.setItem('lab.period',id)
      if(id===period){setModal(null);return}
      const next=readView(periodKey(id)+'.view.'+actor)
      const m=next.month||(target.archive?3:project(target,3).latestMonth)
      const lookup=project(target,m)
      const nextUnit=lookup.teams.find(t=>leads(lookup.teams,actor,t.id))||memberTeams(lookup,actor)[0]||byId(lookup.teams,unit)||lookup.teams.find(t=>t.parent==='eng')||lookup.teams[0]
      setBuffer({})
      setDb(target);setMonth(m);setUnit(nextUnit.id)
      setEditing('')
      setFilters({master:baseFilter,team:baseFilter});setStatsTeam(page==='stats'&&byId(lookup.teams,statsTeam)?statsTeam:'');setSearch(page==='search'?{...search,team:byId(lookup.teams,search.team)?.id||''}:{})
      setTab('plan');setMeeting(false)
      go(create?'master':page);setTab('plan')
      if(create){
        setPlanning({unit:'eng'})
        notify(periodName(id)+' 总表已创建，可以填写第一个目标')
      }
    }catch(e){notify(e.message,true)}
  }
  function refresh(){
    setDb(load(period));setPeriods(savedQuarters())
  }
  async function mutate(payload){
    if(switchingRef.current||period!==current().period)return false
    try{
      const result=await send({actor,period,month,rev:db.rev,...payload})
      refresh()
      return result||true
    }catch(e){notify(e.message,true);return false}
  }
  async function change(request){
    if(meeting||!editable)return false
    const {action,label}=request
    const ok=await mutate({...request,type:'change'})
    if(!ok)return false
    setModal(modal?.kind==='org'?modal:null)
    if(action==='personal'){
      go('my');setFilters(prev=>({...prev,my:{...baseFilter,actionTab:'owned'}}))
    }else if(action==='new'||action==='plan'){
      if(page==='master')setTab('plan')
      setFilter({...baseFilter,collapsed:[],folded:[],metric:''})
    }
    notify(label+(english?' · Saved':' · 已保存'))
    return true
  }
  const priorIssues=page==='my'&&reportable?priorOpen(periods,period,db,month,actor,teams):[]
  async function follow(g,action,issueId,acceptNote){
    if(meeting||!reportable)return
    if(await mutate({type:'follow',action,id:g.id,issueId,acceptNote}))notify('已保存')
  }
  async function submit(items){
    const failed={ok:[],errors:Object.fromEntries(items.map(x=>[x.id,'记录已变化，请重新核对']))}
    if(meeting||!reportable)return failed
    return await mutate({type:'report',items})||failed
  }
  useEffect(()=>{
    let alive=true,running=false
    async function poll(){
      if(!alive||running||switchingRef.current)return
      running=true
      try{
        const seen=current()
        const result=await send({type:'poll'})
        if(!alive||switchingRef.current||seen!==current()||result.version===seen.version&&result.configRevision===seen.configRevision)return
        if(planning){return}
        await send({type:'load',period})
        if(!alive||switchingRef.current||current().period!==period)return
        if(load(period).rev!==db.rev){
          setModal(v=>['batch','quick','drafts'].includes(v?.kind)?v:null)
          notify('另一位用户已更新，当前数据已同步')
        }
        refresh()
      }catch(e){if(alive)notify(e.message,true)}
      finally{running=false}
    }
    const timer=setInterval(poll,2600)
    window.addEventListener('focus',poll)
    return ()=>{alive=false;clearInterval(timer);window.removeEventListener('focus',poll)}
  },[period,planning,db.rev])
  const open=(kind,id='',extra={})=>{
    if(switchingRef.current||period!==current().period)return
    if(kind==='identity'&&!current().simulated)return
    if(meeting&&!['detail','person','source','meeting'].includes(kind))return
    if(!editable&&['new','personal','edit','org','transfer','assign','claim','pick','place'].includes(kind))return
    if(!reportable&&['batch','quick'].includes(kind))return
    if(['batch','quick','drafts'].includes(kind))setEditing('')
    setToast(null)
    if(kind==='edit'){
      const item=byId(all,id)
      if(item?.personal){
        if(item.owner!==actor||!byId(memberUnits,item.team))return notify(english?'No team access':'无权修改此团队的个人目标',true)
        setModal(null);setPlanning({personal:true,unit:item.team});window.scrollTo(0,0);return
      }
    }
    if(kind==='personal'&&!memberUnits.length)return notify(english?'No team membership':'当前账号没有所属团队',true)
    if(kind==='personal'||(kind==='new'&&!extra.support)){
      setModal(null)
      const personal=kind==='personal'
      setPlanning({unit:personal?memberUnits[0]?.id||'':extra.unit||unit,personal})
      window.scrollTo(0,0)
      return
    }
    const back=modal&&['org','meeting','batch','quick','drafts'].includes(modal.kind)?modal:modal?.back
    setModal({kind,id,back,...extra})
  }
  const openGoal=id=>open('detail',id)
  const transfer=id=>open('transfer',id)
  function leavePlanner(){
    setPlanning(null)
    window.scrollTo(0,0)
  }
  const baseContext={planning,leavePlanner,setPlanning,...view,latestMonth,personalRows,all,memberUnits,canPlan,period,periods,periodLabel,calendarMonth,monthLabel,switchQuarter,people,db,change,go,route:{page,team:unit},month,setMonth,actor,manager,team,tl,home,modal,open,openGoal,transfer,close:()=>setModal(modal?.back||null),notify,editable,reportable,phaseLabel,advance,
    drafts,setDrafts,submit,follow,priorIssues,chooseTeam,master,page,filter:filters[page]||baseFilter,setFilter,
    english,setEnglish,statsTeam,setStatsTeam,search,setSearch,tab,setTab,meeting,setMeeting,switchActor,temporary}
  baseContext.calendar=current().calendar
  baseContext.periodsData=catalog
  baseContext.publishedPersonal=view.personalRows.filter(r=>r.owner!==actor&&byId(teams,r.team)?.lead===actor)
  const scope=useScope(baseContext)
  const ctx={...baseContext,...scope,periodControl:<QuarterControl ctx={baseContext}/>,
    archiveIds:Object.keys(catalog).filter(id=>catalog[id].archive),editing,
    editRow:id=>setEditing(editing===id?'':id),
    progressRow:id=>editing===id&&!meeting&&(
    <div className="workflow" key={id+month}>
      <Monthly ctx={ctx} quickId={id} inline onClose={()=>setEditing('')}/>
    </div>
  )}
  const active={master:'engineering',my:'myActions',team:'overview',stats:'teams',map:'okrMap',search:'search'}[page]
  const Page={master:Engineering,team:Team,my:MyActions,stats:Statistics,map:MapView,search:SearchPage}[page]
  return <Studio.Provider value={ctx}><Local.Provider value={ctx}>
    <div inert={switching} aria-busy={switching}>
    <div id="production-view">
      <AppShell active={active} teamScope={{team:team?.name,period}}>
        {db.archive?<Archive key={period+page} ctx={ctx}/>:planning&&editable?<Planner ctx={ctx} key={[period,actor,planning.unit,planning.personal,planning.reset].join(':')}/>:<Page ctx={ctx} key={period+page+actor} />}
      </AppShell>

    </div>
    <div className="workflow">
      {modal&&<Overlay key={modal.kind+modal.id}/>}
      {toast&&<div role="status" className={'toast '+(toast.error?'bad':'')}>{toast.error?<TriangleAlert size={17}/>:<CheckCircle2 size={17}/>}{toast.text}<button onClick={()=>setToast(null)} aria-label="关闭提示"><X size={15}/></button></div>}
    </div>
    </div>
  </Local.Provider></Studio.Provider>
}
export default function Page(){return <Bootstrap App={App}/>}
