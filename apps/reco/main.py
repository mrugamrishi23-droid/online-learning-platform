from __future__ import annotations
import os, asyncio
from typing import Any, Optional
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
import httpx

app=FastAPI(title="Hybrid Course Recommender",version="1.0.0")
courses:dict[str,dict[str,Any]]={}
events:list[dict[str,Any]]=[]
course_ids:list[str]=[]
content=np.zeros((0,0))
cooc=np.zeros((0,0))
vectorizer:Optional[TfidfVectorizer]=None
popularity:dict[str,float]={}
event_weight={"enroll":4.0,"finish_lesson":5.0,"rate":4.0,"wishlist":2.0,"view":1.0,"start_lesson":1.5}

class CourseIn(BaseModel):
    id:str
    title:str
    desc:str=""
    tags:list[str]=Field(default_factory=list)
    skills:list[str]=Field(default_factory=list)
    level:str="BEGINNER"
    avgRating:float=0.0
class EventIn(BaseModel):
    user_id:str
    course_id:str
    event:str
    ts:Optional[str]=None
class LoadRequest(BaseModel):
    courses:list[CourseIn]=Field(default_factory=list)
    events:list[EventIn]=Field(default_factory=list)
class SkillGapRequest(BaseModel):
    user_skills:list[str]=Field(default_factory=list)
    target_skills:list[str]=Field(default_factory=list)
    k:int=Field(default=12,ge=1,le=50)

def rebuild():
    global content,cooc,vectorizer,course_ids,popularity
    course_ids=list(courses.keys())
    if not course_ids:
        content=np.zeros((0,0));cooc=np.zeros((0,0));vectorizer=None;popularity={};return
    docs=[]
    for cid in course_ids:
        c=courses[cid]
        docs.append(" ".join([c.get("title",""),c.get("desc","")," ".join(c.get("tags") or [])," ".join(c.get("skills") or [])]))
    vectorizer=TfidfVectorizer(ngram_range=(1,2),max_features=20000,stop_words="english")
    content=vectorizer.fit_transform(docs).toarray() if any(d.strip() for d in docs) else np.zeros((len(docs),1))
    idx={cid:i for i,cid in enumerate(course_ids)}
    matrix=np.zeros((len(course_ids),len(course_ids)),dtype=float)
    popularity={cid:0.0 for cid in course_ids}
    by_user:dict[str,list[tuple[str,float]]]={}
    for e in events:
        cid=e.get("course_id")
        if cid in popularity:
            w=event_weight.get(e.get("event","view"),1.0)
            popularity[cid]+=w
            by_user.setdefault(e.get("user_id",""),[]).append((cid,w))
    for history in by_user.values():
        unique={}
        for cid,w in history: unique[cid]=max(unique.get(cid,0),w)
        for a,wa in unique.items():
            for b,wb in unique.items():
                if a!=b: matrix[idx[a],idx[b]]+=min(wa,wb)
    cooc=matrix

def rank_scores(scores:np.ndarray,k:int,exclude:set[str]|None=None):
    exclude=exclude or set()
    ranked=sorted(((cid,float(scores[i])) for i,cid in enumerate(course_ids) if cid not in exclude),key=lambda x:x[1],reverse=True)
    return [{"course_id":cid,"score":round(score,6)} for cid,score in ranked[:k]]

def user_history(user_id:str):
    weights={}
    enrolled=set()
    for e in events:
        if e.get("user_id")==user_id:
            cid=e.get("course_id")
            if cid in courses:
                weights[cid]=max(weights.get(cid,0),event_weight.get(e.get("event","view"),1.0))
                if e.get("event")=="enroll": enrolled.add(cid)
    return weights,enrolled

@app.on_event("startup")
async def bootstrap():
    if courses:return
    url=os.getenv("API_BOOTSTRAP_URL","http://localhost:3001/internal/reco-dataset")
    for attempt in range(6):
        try:
            async with httpx.AsyncClient(timeout=8) as client:
                response=await client.get(url)
                if response.is_success:
                    ingest(response.json())
                    return
        except Exception:
            await asyncio.sleep(3)

def ingest(payload:dict):
    global courses,events
    incoming=payload.get("courses",[])
    courses={str(c["id"]):c for c in incoming if c.get("id")}
    events=payload.get("events",[])
    rebuild()

@app.get("/health")
def health():
    return {"status":"ok","courses":len(courses),"events":len(events),"model_ready":bool(course_ids)}

@app.post("/_load")
def load(data:LoadRequest):
    ingest({"courses":[c.model_dump() for c in data.courses],"events":[e.model_dump() for e in data.events]})
    return {"loaded_courses":len(courses),"loaded_events":len(events),"model_ready":bool(course_ids)}

@app.get("/recommend/user")
def recommend_user(user_id:str,k:int=12):
    if not course_ids:return {"items":[],"strategy":"empty"}
    weights,enrolled=user_history(user_id)
    if not weights:
        base=np.array([popularity.get(cid,0.0)+courses[cid].get("avgRating",0)*0.2 for cid in course_ids],dtype=float)
        strategy="cold_start_popularity"
    else:
        idx={cid:i for i,cid in enumerate(course_ids)}
        profile=np.zeros(len(course_ids),dtype=float)
        for cid,w in weights.items():
            profile+=content[idx[cid]]*w
        content_scores=cosine_similarity(profile.reshape(1,-1),content).ravel() if content.size else profile
        collab=np.zeros(len(course_ids),dtype=float)
        for cid,w in weights.items(): collab+=cooc[idx[cid]]*w
        if collab.max()>0: collab=collab/collab.max()
        if content_scores.max()>0: content_scores=content_scores/content_scores.max()
        pop=np.array([popularity.get(cid,0) for cid in course_ids],dtype=float)
        if pop.max()>0:pop=pop/pop.max()
        base=.55*content_scores+.35*collab+.10*pop
        strategy="hybrid_content_collaborative"
    items=rank_scores(base,k,enrolled)
    return {"items":items,"strategy":strategy,"excluded_enrolled":list(enrolled)}

@app.get("/recommend/similar")
def recommend_similar(course_id:str,k:int=12):
    if course_id not in courses:raise HTTPException(404,"Course not found")
    i=course_ids.index(course_id)
    cscore=cosine_similarity(content[i:i+1],content).ravel() if content.size else np.zeros(len(course_ids))
    scores=.8*cscore
    if cooc.size:scores+=.2*cooc[i]/max(1.0,float(cooc[i].max()))
    items=rank_scores(scores,k,{course_id})
    return {"items":items,"strategy":"content_and_cooccurrence"}

@app.post("/recommend/skillgap")
def recommend_skillgap(data:SkillGapRequest):
    missing={s.strip().lower() for s in data.target_skills}-{s.strip().lower() for s in data.user_skills}
    if not missing:return {"missing_skills":[],"items":[]}
    ranked=[]
    for cid,c in courses.items():
        skills={s.lower() for s in (c.get("skills") or [])}
        covered=missing & skills
        if covered:
            coverage=len(covered)/len(missing)
            pop=popularity.get(cid,0.0)
            ranked.append((cid,coverage*0.8+min(pop/20,1)*0.2,sorted(covered)))
    ranked.sort(key=lambda x:x[1],reverse=True)
    return {"missing_skills":sorted(missing),"items":[{"course_id":cid,"score":round(score,6),"covered_skills":covered} for cid,score,covered in ranked[:data.k]]}
