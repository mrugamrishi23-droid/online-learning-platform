import { Module, Injectable, OnModuleInit, Controller, Get, Post, Put, Delete, Body, Param, Query, Req, UseGuards, UnauthorizedException, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { ScheduleModule, Cron } from '@nestjs/schedule';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { NestFactory } from '@nestjs/core';
import { PrismaService } from './prisma.service';
import { Prisma, Role, InteractionEvent, CourseLevel, EnrollmentStatus } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { IsEmail, IsString, MinLength, IsOptional, IsInt, Min, Max, IsArray, IsEnum, IsNumber } from 'class-validator';
import { Transform } from 'class-transformer';
import { MeiliSearch } from 'meilisearch';

class RegisterDto { @IsEmail() email:string; @IsString() @MinLength(8) password:string; @IsString() name:string; }
class LoginDto { @IsEmail() email:string; @IsString() password:string; }
class CourseDto { @IsString() title:string; @IsString() subtitle:string; @IsString() desc:string; @IsEnum(CourseLevel) level:CourseLevel; @IsArray() tags:string[]; @IsString() thumbUrl:string; @IsOptional() @IsArray() skills?:string[]; }
class ProgressDto { @IsString() lessonId:string; @IsInt() @Min(0) secondsWatched:number; }
class QuizDto { @IsArray() answers:number[]; }
class RatingDto { @IsString() courseId:string; @IsInt() @Min(1) @Max(5) stars:number; @IsOptional() @IsString() comment?:string; }
class InteractionDto { @IsString() courseId:string; @IsEnum(InteractionEvent) event:InteractionEvent; @IsOptional() meta?:Record<string,unknown>; }
class SkillGapDto { @IsArray() user_skills:string[]; @IsArray() target_skills:string[]; @IsOptional() @IsInt() @Min(1) @Max(30) k?:number; }

@Injectable()
class AuthService {
 constructor(private db:PrismaService,private jwt:JwtService){}
 async register(d:RegisterDto){const exists=await this.db.user.findUnique({where:{email:d.email}});if(exists)throw new BadRequestException('Email already registered');const user=await this.db.user.create({data:{email:d.email,name:d.name,password:await bcrypt.hash(d.password,12)}});return this.issue(user);}
 async login(d:LoginDto){const user=await this.db.user.findUnique({where:{email:d.email}});if(!user||!(await bcrypt.compare(d.password,user.password)))throw new UnauthorizedException('Invalid email or password');return this.issue(user);}
 issue(user:any){const token=this.jwt.sign({sub:user.id,email:user.email,role:user.role},{expiresIn:'7d'});return {token,user:{id:user.id,email:user.email,name:user.name,role:user.role}};}
 async me(req:any){return this.db.user.findUnique({where:{id:req.user.sub},select:{id:true,email:true,name:true,role:true,createdAt:true}});}
}
@Injectable()
class PlatformService implements OnModuleInit {
 private meili:MeiliSearch;
 constructor(private db:PrismaService,private auth:AuthService){}
 async onModuleInit(){this.meili=new MeiliSearch({host:process.env.MEILI_URL||'http://localhost:7700',apiKey:process.env.MEILI_MASTER_KEY||'local-dev-master-key'});setTimeout(async()=>{await this.syncAll();try{await fetch(`${process.env.RECO_URL||'http://localhost:8000'}/_load`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(await this.dataset())});}catch(e){}},5000);}
 user(req:any){if(!req.user?.sub)throw new UnauthorizedException();return req.user.sub;}
 admin(req:any){if(!['ADMIN','INSTRUCTOR'].includes(req.user?.role))throw new ForbiddenException();return req.user;}
 async courseDoc(c:any){const ratings=c.ratings||await this.db.rating.findMany({where:{courseId:c.id}});const avg=ratings.length?ratings.reduce((s:any,r:any)=>s+r.stars,0)/ratings.length:0;return {id:c.id,title:c.title,subtitle:c.subtitle,desc:c.desc,level:c.level,tags:c.tags,skills:(c.skills||[]).map((s:any)=>s.name),avgRating:avg,thumbUrl:c.thumbUrl};}
 async syncCourse(id:string){const c=await this.db.course.findUnique({where:{id},include:{skills:true,ratings:true}});if(!c)return;try{await this.meili.index('courses').addDocuments([await this.courseDoc(c)]);}catch(e){}}
 async syncAll(){const courses=await this.db.course.findMany({include:{skills:true,ratings:true}});if(courses.length){try{await this.meili.index('courses').addDocuments(await Promise.all(courses.map(c=>this.courseDoc(c))));}catch(e){}}}
 async log(userId:string,courseId:string,event:InteractionEvent,meta:any={}){const rec=await this.db.interaction.create({data:{userId,courseId,event,meta:meta as Prisma.InputJsonValue}});try{await fetch(`${process.env.RECO_URL||'http://localhost:8000'}/_load`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(await this.dataset())});}catch(e){}return rec;}
 async dataset(){const courses=await this.db.course.findMany({include:{skills:true,ratings:true}});const events=await this.db.interaction.findMany({orderBy:{ts:'desc'},take:5000});return {courses:courses.map(c=>({id:c.id,title:c.title,desc:c.desc,tags:c.tags,skills:c.skills.map(s=>s.name),level:c.level,avgRating:c.ratings.length?c.ratings.reduce((a,r)=>a+r.stars,0)/c.ratings.length:0})),events:events.map(e=>({user_id:e.userId,course_id:e.courseId,event:e.event,ts:e.ts.toISOString()}))};}
 async completion(enrollmentId:string){const en=await this.db.enrollment.findUnique({where:{id:enrollmentId},include:{course:{include:{lessons:true,quizzes:true}},progress:true}});if(!en)return;const lessonsDone=en.course.lessons.every(l=>en.progress.some(p=>p.lessonId===l.id&&p.completed));const quizIds=en.course.quizzes.map(q=>q.id);const attempts=quizIds.length?await this.db.quizAttempt.findMany({where:{userId:en.userId,quizId:{in:quizIds},passed:true}}):[];const quizzesDone=quizIds.every(id=>attempts.some(a=>a.quizId===id));if(lessonsDone&&quizzesDone&&en.status!=='COMPLETED')await this.db.enrollment.update({where:{id:enrollmentId},data:{status:EnrollmentStatus.COMPLETED,completedAt:new Date()}});}
 async recommendations(path:string,query:any,body?:any){const url=new URL(`${process.env.RECO_URL||'http://localhost:8000'}${path}`);Object.entries(query||{}).forEach(([k,v])=>url.searchParams.set(k,String(v)));const res=await fetch(url,{method:body?'POST':'GET',headers:{'content-type':'application/json'},body:body?JSON.stringify(body):undefined});if(!res.ok)throw new BadRequestException('Recommendation service unavailable');const data=await res.json();const ids=(data.items||data.course_ids||[]).map((x:any)=>typeof x==='string'?x:x.course_id||x.id);const courses=await this.db.course.findMany({where:{id:{in:ids}},include:{skills:true,ratings:true,author:{select:{name:true}}}});const map=new Map(courses.map(c=>[c.id,c]));return {...data,items:ids.map(id=>map.get(id)).filter(Boolean)};}
}
function bearer(req:any){const h=req.headers.authorization||'';const t=h.startsWith('Bearer ')?h.slice(7):req.cookies?.token;return t;}
@Injectable()
class JwtGuard {
 constructor(private jwt:JwtService){}
 async canActivate(ctx:any){const req=ctx.switchToHttp().getRequest();const token=bearer(req);if(!token)throw new UnauthorizedException();try{req.user=this.jwt.verify(token,{secret:process.env.JWT_SECRET||'dev-only-change-this-secret'});return true;}catch(e){throw new UnauthorizedException();}}
}
@Controller()
class ApiController {
 constructor(private db:PrismaService,private auth:AuthService,private p:PlatformService){}
 @Get('health') health(){return {status:'ok',service:'api'};}
 @Post('auth/register') register(@Body() d:RegisterDto){return this.auth.register(d);}
 @Post('auth/login') login(@Body() d:LoginDto){return this.auth.login(d);}
 @Get('auth/me') @UseGuards(JwtGuard) me(@Req() r:any){return this.auth.me(r);}
 @Get('courses') async courses(@Query('q') q:string,@Query('level') level:string){return this.db.course.findMany({where:{AND:[q?{OR:[{title:{contains:q,mode:'insensitive'}},{desc:{contains:q,mode:'insensitive'}}]}:{},level?{level:level as CourseLevel}:{}]},include:{skills:true,author:{select:{name:true}},ratings:true,lessons:{orderBy:{order:'asc'}}},orderBy:{createdAt:'desc'}});}
 @Get('courses/:id') async course(@Param('id') id:string){const c=await this.db.course.findUnique({where:{id},include:{skills:true,author:{select:{name:true}},lessons:{orderBy:{order:'asc'}},ratings:{include:{user:{select:{name:true}}}},quizzes:true}});if(!c)throw new NotFoundException();return c;}
 @Post('courses') @UseGuards(JwtGuard) async createCourse(@Req() r:any,@Body() d:CourseDto){this.p.admin(r);const c=await this.db.course.create({data:{...d,authorId:r.user.sub,skills:{connectOrCreate:(d.skills||[]).map(name=>({where:{name},create:{name}}))}}});await this.p.syncCourse(c.id);return c;}
 @Put('courses/:id') @UseGuards(JwtGuard) async updateCourse(@Req() r:any,@Param('id') id:string,@Body() d:CourseDto){this.p.admin(r);const c=await this.db.course.update({where:{id},data:{title:d.title,subtitle:d.subtitle,desc:d.desc,level:d.level,tags:d.tags,thumbUrl:d.thumbUrl,skills:{set:[],connectOrCreate:(d.skills||[]).map(name=>({where:{name},create:{name}}))}}});await this.p.syncCourse(id);return c;}
 @Delete('courses/:id') @UseGuards(JwtGuard) async deleteCourse(@Req() r:any,@Param('id') id:string){this.p.admin(r);await this.db.course.delete({where:{id}});try{await this.p['meili'].index('courses').deleteDocument(id);}catch(e){}return {deleted:true};}
 @Post('enrollments/:courseId') @UseGuards(JwtGuard) async enroll(@Req() r:any,@Param('courseId') courseId:string){const userId=this.p.user(r);const en=await this.db.enrollment.upsert({where:{userId_courseId:{userId,courseId}},update:{status:'ACTIVE'},create:{userId,courseId}});await this.p.log(userId,courseId,InteractionEvent.enroll);return en;}
 @Get('enrollments/me') @UseGuards(JwtGuard) enrollments(@Req() r:any){return this.db.enrollment.findMany({where:{userId:this.p.user(r)},include:{course:{include:{lessons:true,skills:true}},progress:true},orderBy:{startedAt:'desc'}});}
 @Get('enrollments/:id/certificate') @UseGuards(JwtGuard) async certificate(@Req() r:any,@Param('id') id:string){const en=await this.db.enrollment.findFirst({where:{id,userId:this.p.user(r),status:'COMPLETED'},include:{user:true,course:true}});if(!en)throw new BadRequestException('Course is not completed');return {certificateId:`CERT-${en.id.toUpperCase()}`,student:en.user.name,course:en.course.title,completedAt:en.completedAt,issuer:'Online Learning Academy'};}
 @Post('wishlists/:courseId/toggle') @UseGuards(JwtGuard) async wishlist(@Req() r:any,@Param('courseId') courseId:string){const userId=this.p.user(r),where={userId_courseId:{userId,courseId}};const old=await this.db.wishlist.findUnique({where});if(old){await this.db.wishlist.delete({where:{id:old.id}});return {saved:false};}await this.db.wishlist.create({data:{userId,courseId}});await this.p.log(userId,courseId,InteractionEvent.wishlist);return {saved:true};}
 @Get('wishlists/me') @UseGuards(JwtGuard) wishlists(@Req() r:any){return this.db.wishlist.findMany({where:{userId:this.p.user(r)},include:{course:true}});}
 @Post('progress/:enrollmentId') @UseGuards(JwtGuard) async progress(@Req() r:any,@Param('enrollmentId') enrollmentId:string,@Body() d:ProgressDto){const en=await this.db.enrollment.findFirst({where:{id:enrollmentId,userId:this.p.user(r)}});if(!en)throw new NotFoundException('Enrollment not found');const lesson=await this.db.lesson.findFirst({where:{id:d.lessonId,courseId:en.courseId}});if(!lesson)throw new NotFoundException('Lesson not found');const completed=d.secondsWatched>=Math.ceil(lesson.durationS*.9);const p=await this.db.progress.upsert({where:{enrollmentId_lessonId:{enrollmentId,lessonId:d.lessonId}},update:{secondsWatched:Math.max(d.secondsWatched,(await this.db.progress.findUnique({where:{enrollmentId_lessonId:{enrollmentId,lessonId:d.lessonId}}}))?.secondsWatched||0),completed},create:{enrollmentId,lessonId:d.lessonId,secondsWatched:d.secondsWatched,completed}});if(completed)await this.p.log(this.p.user(r),en.courseId,InteractionEvent.finish_lesson);await this.p.completion(enrollmentId);return p;}
 @Post('quizzes/:id/attempt') @UseGuards(JwtGuard) async attempt(@Req() r:any,@Param('id') id:string,@Body() d:QuizDto){const quiz=await this.db.quiz.findUnique({where:{id}});if(!quiz)throw new NotFoundException();const items=Array.isArray(quiz.items)?quiz.items as any[]:[];if(d.answers.length!==items.length)throw new BadRequestException('Answer count does not match quiz');const correct=items.reduce((n,item,i)=>n+(Number(d.answers[i])===Number(item.answer)?1:0),0);const scorePct=items.length?correct/items.length*100:0;const passed=scorePct>=quiz.passPct;const result=await this.db.quizAttempt.create({data:{quizId:id,userId:this.p.user(r),scorePct,passed}});const en=await this.db.enrollment.findUnique({where:{userId_courseId:{userId:this.p.user(r),courseId:quiz.courseId}}});if(en)await this.p.completion(en.id);return {...result,items:items.map(({answer,...item})=>item)};}
 @Post('ratings') @UseGuards(JwtGuard) async rating(@Req() r:any,@Body() d:RatingDto){const userId=this.p.user(r);const rating=await this.db.rating.upsert({where:{userId_courseId:{userId,courseId:d.courseId}},update:{stars:d.stars,comment:d.comment||''},create:{...d,userId}});await this.p.log(userId,d.courseId,InteractionEvent.rate,{stars:d.stars});await this.p.syncCourse(d.courseId);return rating;}
 @Post('interactions') @UseGuards(JwtGuard) interaction(@Req() r:any,@Body() d:InteractionDto){return this.p.log(this.p.user(r),d.courseId,d.event,d.meta||{});}
 @Get('search/courses') async search(@Query('q') q=' ',@Query('level') level:string,@Query('skill') skill:string,@Query('minRating') minRating:string){try{const filters=[];if(level)filters.push(`level = "${level}"`);if(skill)filters.push(`skills = "${skill}"`);if(minRating)filters.push(`avgRating >= ${Number(minRating)}`);const result=await this.p['meili'].index('courses').search(q,{filter:filters.length?filters:undefined,limit:50});return {hits:result.hits,totalHits:result.estimatedTotalHits};}catch(e){return {hits:await this.courses(q,level),totalHits:0};}}
 @Post('search/reindex') @UseGuards(JwtGuard) async reindex(@Req() r:any){this.p.admin(r);await this.p.syncAll();return {reindexed:true};}
 @Get('reco/user') @UseGuards(JwtGuard) recoUser(@Req() r:any,@Query('k') k='12'){return this.p.recommendations('/recommend/user',{user_id:r.user.sub,k});}
 @Get('reco/similar') similar(@Query('course_id') id:string,@Query('k') k='12'){return this.p.recommendations('/recommend/similar',{course_id:id,k});}
 @Post('reco/skillgap') skillgap(@Body() d:SkillGapDto){return this.p.recommendations('/recommend/skillgap',{},d);}
 @Get('internal/reco-dataset') dataset(){return this.p.dataset();}
 @Get('analytics/overview') @UseGuards(JwtGuard) async analytics(@Req() r:any){if(r.user.role!=='ADMIN')throw new ForbiddenException();const [views,enrolls,progress,attempts,recoClicks,courses]=await Promise.all([this.db.interaction.count({where:{event:'view'}}),this.db.enrollment.count(),this.db.progress.count({where:{completed:true}}),this.db.quizAttempt.findMany(),this.db.interaction.count({where:{event:'view',meta:{path:['source'],equals:'recommendation'}}}),this.db.course.count()]);const totalLessons=await this.db.lesson.count();return {courses,enrollments:enrolls,courseCtr:views?recoClicks/views*100:0,enrollConversion:views?enrolls/views*100:0,lessonCompletion:totalLessons?progress/totalLessons*100:0,quizPassRate:attempts.length?attempts.filter(a=>a.passed).length/attempts.length*100:0,recommendationCtr:views?recoClicks/views*100:0};}
}
@Injectable()
class SyncJob {
 constructor(private p:PlatformService){}
 @Cron('*/10 * * * *') async sync(){await this.p.syncAll();try{await fetch(`${process.env.RECO_URL||'http://localhost:8000'}/_load`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(await this.p.dataset())});}catch(e){}}
}
@Module({imports:[ScheduleModule.forRoot(),JwtModule.register({secret:process.env.JWT_SECRET||'dev-only-change-this-secret',signOptions:{expiresIn:'7d'}})],controllers:[ApiController],providers:[PrismaService,AuthService,PlatformService,JwtGuard,SyncJob]})
export class AppModule {}
