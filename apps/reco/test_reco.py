from fastapi.testclient import TestClient
import main

client=TestClient(main.app)
def setup_data():
    client.post("/_load",json={"courses":[
      {"id":"a","title":"Python data analysis","desc":"pandas analytics","tags":["data"],"skills":["Python","Pandas"]},
      {"id":"b","title":"Machine learning","desc":"models and prediction","tags":["ml"],"skills":["Python","ML"]},
      {"id":"c","title":"Cloud DevOps","desc":"containers and deployment","tags":["cloud"],"skills":["Docker","Kubernetes"]}
    ],"events":[{"user_id":"u1","course_id":"a","event":"enroll"},{"user_id":"u1","course_id":"b","event":"view"}]})
def test_cold_start():
    setup_data()
    r=client.get("/recommend/user",params={"user_id":"new","k":2})
    assert r.status_code==200 and len(r.json()["items"])==2
def test_hybrid_user_recommendation():
    setup_data()
    r=client.get("/recommend/user",params={"user_id":"u1"})
    assert r.json()["strategy"]=="hybrid_content_collaborative"
    assert all(x["course_id"]!="a" for x in r.json()["items"])
def test_similar_courses():
    setup_data()
    r=client.get("/recommend/similar",params={"course_id":"a"})
    assert r.status_code==200 and all(x["course_id"]!="a" for x in r.json()["items"])
def test_skill_gap():
    setup_data()
    r=client.post("/recommend/skillgap",json={"user_skills":["Python"],"target_skills":["Python","Docker","Kubernetes"]})
    assert "docker" in r.json()["missing_skills"]
    assert r.json()["items"][0]["course_id"]=="c"
