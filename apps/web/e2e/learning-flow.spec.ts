import {test,expect} from '@playwright/test';
test('student can sign in and browse a course',async({page})=>{
 await page.goto('http://localhost:3000/login');
 await page.getByRole('button',{name:'Sign in'}).click();
 await expect(page).toHaveURL(/localhost:3000\//);
 await page.goto('http://localhost:3000/courses');
 await expect(page.getByRole('heading',{name:'Explore courses'})).toBeVisible();
});
