import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
describe('API module smoke test',()=>{it('creates the application dependency graph',async()=>{const module=await Test.createTestingModule({imports:[AppModule]}).compile();expect(module).toBeDefined();await module.close();});});
