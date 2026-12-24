import type {Page} from "@playwright/test";

export async function attach(p:Page,name:string) {
  await p.getByRole("button",{name:"Attach",exact:true}).click();
  await p.getByRole("menuitem",{name,exact:true}).click();
}
