// Keeps drafts on the server in step with what is on the page. Edits are merged
// into one save after a short pause, a failed save is repeated until it lands,
// and only a real change by someone else is reported as a conflict.
const plain=value=>JSON.stringify(JSON.parse(JSON.stringify(value??null)))
const transient=error=>['offline','signin','server','busy'].includes(error.code)

/** Progress drafts belong to one person, so two windows can be combined row by row. */
export function combineRows(before,theirs,mine){
  const [a,b,c]=[before,theirs,mine].map(rows=>rows||{})
  const result={}
  for(const id of new Set([...Object.keys(b),...Object.keys(c)])){
    const row=plain(a[id])===plain(c[id])?b[id]:c[id]
    if(row!==undefined)result[id]=row
  }
  return result
}

const changedElsewhere=()=>Object.assign(Error('草稿已在其他窗口或由他人更新，请核对。'),{code:'draft-conflict'})
export function createDraftSync({send,delay=800,longest=5000,retry=4000,conflict=changedElsewhere}){
  const entries=new Map(), listeners=new Set()
  const emit=()=>{for(const listener of listeners)listener()}
  const waiting=e=>e.dirty||!!e.running
  const mark=(e,status,error=null)=>{e.status=status;e.error=error;emit()}
  function schedule(e,after){
    clearTimeout(e.timer)
    e.timer=setTimeout(()=>start(e).catch(()=>{}),after)
  }
  const pause=e=>schedule(e,Math.max(0,Math.min(delay,e.since+longest-Date.now())))
  function start(e){
    clearTimeout(e.timer)
    e.running??=save(e).finally(()=>{
      e.running=null
      if(e.dirty&&transient(e.error||{}))schedule(e,e.wait=Math.min(15000,(e.wait||retry/2)*2))
      else if(e.dirty&&!e.error)pause(e)
      emit()
    })
    return e.running
  }
  async function save(e){
    try{
      for(let conflicts=0,done=false;e.dirty&&!done;){
        const text=plain(e.body)
        e.dirty=false;e.since=0
        if(text===e.saved&&!e.unconfirmed.length)break
        mark(e,'saving')
        try{
          const {rev}=await send({type:'draft',...e.target,rev:e.rev,body:JSON.parse(text)})
          Object.assign(e,{rev,saved:text,unconfirmed:[],wait:0})
          done=true
        }catch(error){
          e.dirty=true
          if(transient(error))e.unconfirmed.push(text)
          else if(error.code!=='draft-conflict'||++conflicts>3)throw error
          // The save may have arrived even though its answer did not.
          await compare(e)
          if(transient(error)&&e.dirty)throw error
        }
      }
      mark(e,e.dirty?'pending':'saved')
    }catch(error){
      mark(e,error.code==='draft-conflict'?'conflict':transient(error)?error.code:'failed',error)
      throw error
    }
  }
  async function compare(e){
    const remote=await send({type:'draftState',...e.target})
    const text=plain(remote.body)
    if(remote.rev===e.rev)return
    const known=e.unconfirmed.includes(text)||text===plain(e.body)
    if(!known&&e.target.scope!=='progress'){
      e.remote=remote
      throw conflict()
    }
    if(!known)e.body=combineRows(JSON.parse(e.saved||'null'),remote.body,e.body)
    Object.assign(e,{rev:remote.rev,saved:text,unconfirmed:[]})
    if(plain(e.body)===text)e.dirty=false
  }
  const at=(owner,label)=>owner+'|'+label
  function open(owner,label,target){
    const key=at(owner,label)
    if(!entries.has(key))entries.set(key,{rev:0,author:'',body:null,saved:plain(null),unconfirmed:[],status:'saved'})
    const e=entries.get(key)
    if(target)e.target=target
    return e
  }
  return {
    subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener)},
    /** Replaces settled drafts with what the server returned and leaves unsaved work alone. */
    adopt(owner,drafts){
      const result={}
      for(const [label,{rev,author,body}] of Object.entries(drafts)){
        const e=open(owner,label)
        if(!waiting(e)&&e.status!=='conflict'&&rev>=e.rev){
          // A page that is showing this draft has to start over from the new text, not save its own over it.
          if(rev!==e.rev)e.replaced=(e.replaced||0)+1
          Object.assign(e,{rev,author,body,saved:rev?plain(body):plain(null),unconfirmed:[],status:'saved',error:null})
        }
        result[label]=e
      }
      for(const [key,e] of entries)if(key.startsWith(owner+'|')){
        const label=key.slice(owner.length+1)
        if(result[label])continue
        if(waiting(e)||e.status==='conflict')result[label]=e
        else entries.delete(key)
      }
      return result
    },
    edit(owner,label,target,body){
      const e=open(owner,label,target)
      e.body=body
      e.dirty=true
      e.since||=Date.now()
      if(e.status==='conflict'){emit();return e}
      if(!e.running&&!transient(e.error||{})){
        mark(e,'pending')
        pause(e)
      }else emit()
      return e
    },
    async flush(owner,label){
      const e=entries.get(at(owner,label))
      while(e&&e.status!=='conflict'&&waiting(e))await (e.running||start(e))
      if(e?.status==='conflict'||e?.status==='failed')throw e.error
    },
    /** Starts every waiting save at once and returns the drafts that did not land. */
    async flushAll(){
      await Promise.allSettled([...entries.values()].filter(e=>waiting(e)&&e.status!=='conflict').map(e=>e.running||start(e)))
      return [...entries.values()].filter(e=>waiting(e)||e.status==='conflict')
    },
    /** Gives up on drafts the server will not take. */
    drop(list){
      for(const [key,e] of entries)if(list.includes(e)){clearTimeout(e.timer);entries.delete(key)}
      emit()
    },
    resolve(owner,label,keepMine){
      const e=entries.get(at(owner,label))
      if(!e?.remote)return
      const {rev,author,body}=e.remote
      Object.assign(e,{rev,author,saved:plain(body),unconfirmed:[],remote:null,error:null,dirty:keepMine})
      if(keepMine){mark(e,'pending');schedule(e,0)}
      else{e.body=body;mark(e,'saved')}
    },
    unsaved:()=>[...entries.values()].some(e=>waiting(e)||e.status==='conflict'),
    get:(owner,label)=>entries.get(at(owner,label))
  }
}
