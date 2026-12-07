"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import styles from "./EventQuestions.module.css";

type Answer={id:string;authorName:string;authorRole:"customer"|"admin";body:string;createdAt:string};
type Question={id:string;authorName:string;body:string;createdAt:string;answers:Answer[]};
const prettyDate=(v:string)=>new Date(v).toLocaleString("en-PH",{timeZone:"Asia/Manila",month:"short",day:"numeric",year:"numeric",hour:"numeric",minute:"2-digit"});
const initials=(v:string)=>v.trim().split(/\s+/).slice(0,2).map(part=>part.charAt(0).toUpperCase()).join("")||"R";

export default function EventQuestions({eventId,eventSlug,signedIn}:{eventId:string;eventSlug:string;signedIn:boolean}){
 const [questions,setQuestions]=useState<Question[]>([]);
 const [loaded,setLoaded]=useState(false);
 const [error,setError]=useState<string|null>(null);
 const [notice,setNotice]=useState<string|null>(null);
 const [draft,setDraft]=useState("");
 const [answerDrafts,setAnswerDrafts]=useState<Record<string,string>>({});
 const [replyingTo,setReplyingTo]=useState<string|null>(null);
 const [busy,setBusy]=useState(false);
 const endpoint="/api/events/"+eventId+"/questions";
 const loginUrl="/login?next="+encodeURIComponent("/events/"+eventSlug);

 const refresh=useCallback(async(signal?:AbortSignal)=>{
  const response=await fetch(endpoint,{cache:"no-store",credentials:"same-origin",signal});
  const result=await response.json();
  if(!response.ok)throw new Error(result.error||"Questions could not be loaded.");
  setQuestions(Array.isArray(result.questions)?result.questions:[]);
  setError(null);setLoaded(true);
 },[endpoint]);

 useEffect(()=>{
  let active=true,running=false;const controller=new AbortController();
  const load=async()=>{if(running||document.visibilityState==="hidden")return;running=true;try{await refresh(controller.signal);}catch(e){if(active&&!controller.signal.aborted){setError(e instanceof Error?e.message:"Questions could not be loaded.");setLoaded(true);}}finally{running=false;}};
  void load();const timer=window.setInterval(()=>void load(),20000);
  window.addEventListener("focus",load);document.addEventListener("visibilitychange",load);
  return()=>{active=false;controller.abort();window.clearInterval(timer);window.removeEventListener("focus",load);document.removeEventListener("visibilitychange",load);};
 },[refresh]);

 const post=async(url:string,body:string)=>{const response=await fetch(url,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({body})});const result=await response.json();if(!response.ok)throw new Error(result.error||"Your post could not be saved.");};
 const ask=async(event:React.FormEvent<HTMLFormElement>)=>{event.preventDefault();if(busy)return;setBusy(true);setError(null);setNotice(null);try{await post(endpoint,draft);setDraft("");setNotice("Your question has been posted.");await refresh();}catch(e){setError(e instanceof Error?e.message:"Your question could not be posted.");}finally{setBusy(false);}};
 const answer=async(event:React.FormEvent<HTMLFormElement>,questionId:string)=>{event.preventDefault();if(busy)return;setBusy(true);setError(null);setNotice(null);try{await post(endpoint+"/"+questionId+"/answers",answerDrafts[questionId]??"");setAnswerDrafts(prev=>({...prev,[questionId]:""}));setReplyingTo(null);setNotice("Your answer has been posted.");await refresh();}catch(e){setError(e instanceof Error?e.message:"Your answer could not be posted.");}finally{setBusy(false);}};

 return <section id="event-questions" className={styles.section} aria-labelledby="event-questions-title">
  <div className={styles.sectionTopline}>
   <span className={styles.eyebrow}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-3.5 2v-5.2A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11.5h8M8 14.5h5"/></svg>COMMUNITY DISCUSSION</span>
   <span className={styles.count}>{questions.length} {questions.length===1?"question":"questions"}</span>
  </div>
  <div className={styles.heading}>
   <div><h2 id="event-questions-title">Questions &amp; Answers</h2><p>Need to know something about this event? Ask the organizers or get help from other riders.</p></div>
  </div>
  {error?<p className={styles.error} role="alert">{error}<button type="button" onClick={()=>void refresh().catch(e=>setError(e instanceof Error?e.message:"Please try again."))}>Try again</button></p>:null}
  {notice?<p className={styles.success} role="status">{notice}</p>:null}
  {signedIn?
   <form className={styles.askForm} onSubmit={ask}>
    <div className={styles.askIntro}>
     <span className={styles.askIcon} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5A8.5 8.5 0 0 0 12 3.5Z"/><path d="M12 10.5v5M12 7.5h.01"/></svg></span>
     <div><strong>Ask the community</strong><span>Your question will be visible to other visitors of this event page.</span></div>
    </div>
    <label className={styles.srOnly} htmlFor={"event-question-"+eventId}>Your question</label>
    <textarea id={"event-question-"+eventId} value={draft} onChange={e=>setDraft(e.target.value)} minLength={5} maxLength={1200} rows={3} placeholder="e.g. What time should participants arrive for the ride?" required/>
    <div className={styles.formFooter}><small>{draft.length}/1200 characters</small><button type="submit" disabled={busy||draft.trim().length<5}>{busy?"Posting…":"Post question"}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></div>
   </form>
   :<div className={styles.signInNote}><span>Join the discussion</span><p>Sign in to ask a question or share an answer with other riders.</p><Link href={loginUrl}>Sign in to participate</Link></div>}

  <div className={styles.questionList}>
   {!loaded?<p className={styles.empty}>Loading event questions…</p>:null}
   {loaded&&!questions.length?<div className={styles.emptyState}><span className={styles.emptyIcon} aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-3.5 2v-5.2A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11.5h8M8 14.5h5"/></svg></span><strong>No questions yet</strong><span>Start the conversation by asking the first question about this event.</span></div>:null}
   {questions.map(question=><article key={question.id} className={styles.question}>
    <header className={styles.questionHeader}>
     <div className={styles.author}><span className={styles.avatar} aria-hidden="true">{initials(question.authorName)}</span><span className={styles.authorDetails}><strong>{question.authorName}</strong><time dateTime={question.createdAt}>{prettyDate(question.createdAt)}</time></span></div>
     <span className={styles.questionTag}>QUESTION</span>
    </header>
    <p className={styles.questionBody}>{question.body}</p>
    <div className={styles.answersHeading}><span>{question.answers.length?"Answers ("+question.answers.length+")":"Answers"}</span>{question.answers.length?<span className={styles.answeredTag}>Community replies</span>:null}</div>
    {question.answers.length?
     <div className={styles.answers}>{question.answers.map(item=><div key={item.id} className={styles.answer+(item.authorRole==="admin"?" "+styles.adminAnswer:"")}>
      <div className={styles.answerHeader}>
       <span className={styles.avatar+(item.authorRole==="admin"?" "+styles.adminAvatar:"")} aria-hidden="true">{item.authorRole==="admin"?"L":initials(item.authorName)}</span>
       <span className={styles.answerAuthor}><strong>{item.authorName}</strong>{item.authorRole==="admin"?<span className={styles.shopBadge}>LNR Cycle Center</span>:null}<time dateTime={item.createdAt}>{prettyDate(item.createdAt)}</time></span>
      </div>
      <p>{item.body}</p>
     </div>)}</div>
     :<p className={styles.noAnswers}>No replies yet. Be the first to help.</p>}
    {signedIn?(replyingTo===question.id?
     <form className={styles.answerForm} onSubmit={e=>void answer(e,question.id)}>
      <label htmlFor={"event-answer-"+question.id}>Write an answer</label>
      <textarea id={"event-answer-"+question.id} rows={2} minLength={2} maxLength={1200} required value={answerDrafts[question.id]??""} onChange={e=>setAnswerDrafts(prev=>({...prev,[question.id]:e.target.value}))} placeholder="Share a helpful answer with other riders…"/>
      <div className={styles.formFooter}><small>{(answerDrafts[question.id]??"").length}/1200 characters</small><button type="button" className={styles.cancel} onClick={()=>setReplyingTo(null)} disabled={busy}>Cancel</button><button type="submit" disabled={busy||(answerDrafts[question.id]??"").trim().length<2}>{busy?"Posting…":"Post answer"}</button></div>
     </form>
     :<button type="button" className={styles.replyButton} onClick={()=>setReplyingTo(question.id)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-3.5 2v-5.2A7.5 7.5 0 1 1 20 11.5Z"/><path d="M8 11.5h8"/></svg>Answer this question</button>):null}
   </article>)}
  </div>
  <p className={styles.guideline}>Keep questions and answers relevant to the event and respectful to other participants.</p>
 </section>;
}
