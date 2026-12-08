import { PrismaClient, Role, CourseLevel, InteractionEvent } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const demoPassword = 'Password123!';
const rawCourses = [
  ['Python Programming Masterclass','From fundamentals to practical automation','Learn Python syntax, functions, OOP, files and practical scripting.','BEGINNER',['Python','Programming','Git'],'https://images.unsplash.com/photo-1526379095098-d400fd0bf935?w=900'],
  ['SQL & Database Design','Query, model and optimize relational data','Build normalized schemas and master joins, aggregations, indexes and transactions.','BEGINNER',['SQL','PostgreSQL','Databases'],'https://images.unsplash.com/photo-1544383835-bda2bc66a55d?w=900'],
  ['Full-Stack Web Development','Build modern web applications end to end','Create responsive interfaces and robust APIs using React, TypeScript and Node.js.','INTERMEDIATE',['React','TypeScript','Node.js','HTML','CSS'],'https://images.unsplash.com/photo-1498050108023-c5249f4df085?w=900'],
  ['Machine Learning Foundations','Train and evaluate predictive models','Explore supervised learning, feature engineering, validation and model evaluation.','INTERMEDIATE',['Python','Machine Learning','scikit-learn','Statistics'],'https://images.unsplash.com/photo-1555949963-ff9fe0c870eb?w=900'],
  ['Deep Learning with PyTorch','Neural networks from tensors to training loops','Understand backpropagation, CNNs, optimization and model deployment.','ADVANCED',['Python','Deep Learning','PyTorch','Machine Learning'],'https://images.unsplash.com/photo-1677442136019-21780ecad995?w=900'],
  ['Cloud Computing on AWS','Deploy scalable cloud-native workloads','Learn core cloud services, IAM, networking, storage and deployment patterns.','INTERMEDIATE',['AWS','Cloud','Docker','Linux'],'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=900'],
  ['DevOps & Kubernetes','Automate delivery and orchestrate containers','Build CI/CD pipelines and deploy services with Docker and Kubernetes.','ADVANCED',['DevOps','Kubernetes','Docker','Linux'],'https://images.unsplash.com/photo-1667372393119-3d4c48d07fc9?w=900'],
  ['Data Analytics with Python','Turn raw data into clear insights','Use pandas, visualization and exploratory analysis to answer business questions.','BEGINNER',['Python','Pandas','Data Analytics','Statistics'],'https://images.unsplash.com/photo-1551288049-bebda4e38f71?w=900'],
  ['Power BI Business Intelligence','Design interactive business dashboards','Model data, write DAX measures and publish useful reports.','INTERMEDIATE',['Power BI','Data Analytics','SQL'],'https://images.unsplash.com/photo-1460925895917-afdab827c52f?w=900'],
  ['Cybersecurity Essentials','Protect systems and understand common attacks','Learn networking, threat modeling, access control and security monitoring.','BEGINNER',['Cybersecurity','Networking','Linux'],'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?w=900'],
  ['Natural Language Processing','Build applications that understand text','Explore tokenization, embeddings, transformers and text classification.','ADVANCED',['Python','NLP','Deep Learning','Machine Learning'],'https://images.unsplash.com/photo-1451187580459-43490279c0fa?w=900'],
  ['Git, GitHub & Team Workflows','Collaborate confidently on software projects','Practice branching, pull requests, reviews and release workflows.','BEGINNER',['Git','GitHub','DevOps'],'https://images.unsplash.com/photo-1556075798-4825dfaaf498?w=900']
];
const lessonTitles = [['Getting started and setup','Core concepts and syntax','Build a practical mini project'],['Data model fundamentals','Queries and relationships','Performance and best practices'],['Foundations and tooling','Build the core application','Testing and deployment']];
async function main() {
  const users = await Promise.all([
    prisma.user.upsert({where:{email:'student@demo.com'},update:{},create:{email:'student@demo.com',name:'Alex Student',role:Role.STUDENT,password:await bcrypt.hash(demoPassword,10)}}),
    prisma.user.upsert({where:{email:'instructor@demo.com'},update:{},create:{email:'instructor@demo.com',name:'Taylor Instructor',role:Role.INSTRUCTOR,password:await bcrypt.hash(demoPassword,10)}}),
    prisma.user.upsert({where:{email:'admin@demo.com'},update:{},create:{email:'admin@demo.com',name:'Platform Admin',role:Role.ADMIN,password:await bcrypt.hash(demoPassword,10)}})
  ]);
  const instructor=users[1];
  const courseIds:string[]=[];
  for (let i=0;i<rawCourses.length;i++) {
    const c=rawCourses[i];
    const course=await prisma.course.create({data:{
      title:c[0] as string,subtitle:c[1] as string,desc:c[2] as string,level:c[3] as CourseLevel,
      tags:c[4] as string[],thumbUrl:c[5] as string,authorId:instructor.id,
      skills:{connectOrCreate:(c[4] as string[]).map(name=>({where:{name},create:{name}}))},
      lessons:{create:(lessonTitles[i%3]).map((title,j)=>({title,order:j+1,durationS:360+j*120,videoUrl:'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4',contentMd:`# ${title}\n\nIn this lesson you will learn the key ideas behind **${c[0]}**.\n\n- Understand the core concepts\n- Practice with a guided example\n- Review the important takeaways\n\n## Practice\nTry the concepts in your own development environment.`}))},
    }});
    courseIds.push(course.id);
    const lesson=await prisma.lesson.findFirst({where:{courseId:course.id},orderBy:{order:'asc'}});
    await prisma.quiz.create({data:{courseId:course.id,lessonId:lesson?.id,title:`${c[0]} knowledge check`,passPct:70,items:[
      {question:'Which practice helps you learn a technical concept?',options:['Avoid practice','Build and test an example','Skip documentation','Never review'],answer:1},
      {question:'What should you do when an application fails?',options:['Ignore the error','Change random files','Inspect logs and reproduce it','Delete the project'],answer:2},
      {question:'Which is a good engineering habit?',options:['Version control','Hard-coded secrets','No tests','No documentation'],answer:0}
    ]}});
  }
  const student=users[0];
  for (let i=0;i<6;i++) {
    const courseId=courseIds[i];
    const enrollment=await prisma.enrollment.upsert({where:{userId_courseId:{userId:student.id,courseId}},update:{},create:{userId:student.id,courseId,status:i===0? 'COMPLETED':'ACTIVE',completedAt:i===0?new Date():null}});
    const lesson=await prisma.lesson.findFirst({where:{courseId},orderBy:{order:'asc'}});
    if (lesson) await prisma.progress.upsert({where:{enrollmentId_lessonId:{enrollmentId:enrollment.id,lessonId:lesson.id}},update:{},create:{enrollmentId:enrollment.id,lessonId:lesson.id,completed:i===0,secondsWatched:i===0?360:180}});
    await prisma.rating.upsert({where:{userId_courseId:{userId:student.id,courseId}},update:{stars:4+(i%2),comment:'Clear explanations and useful examples.'},create:{userId:student.id,courseId,stars:4+(i%2),comment:'Clear explanations and useful examples.'}});
  }
  const events=[InteractionEvent.view,InteractionEvent.wishlist,InteractionEvent.enroll,InteractionEvent.start_lesson,InteractionEvent.finish_lesson,InteractionEvent.rate];
  for(let i=0;i<60;i++){
    const user=users[i%3], courseId=courseIds[(i*7+i%5)%courseIds.length];
    await prisma.interaction.create({data:{userId:user.id,courseId,event:events[i%events.length],meta:{source:'seed',sequence:i},ts:new Date(Date.now()-i*3600000)}});
  }
  console.log(`Seeded ${courseIds.length} courses and demo accounts.`);
}
main().catch(e=>{console.error(e);process.exit(1)}).finally(()=>prisma.$disconnect());
