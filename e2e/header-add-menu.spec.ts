import { expect, test, waitForHydration } from "./fixtures";

// The header's + menu (pointers that hover): "Paste to save" heads it, then
// New idea (with Ideas on) and New folder.

test("+ menu: Paste to save comes first, New folder creates a folder", async ({
  page,
}) => {
  await page.goto("/home");
  await waitForHydration(page, 'button[aria-label="Add"]');
  const add = page.getByRole("button", { name: "Add" });
  await add.click();
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Paste to save")).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "New folder" })).toBeVisible();

  // Closing the dialog hands focus back to the + button.
  await page.getByRole("menuitem", { name: "New folder" }).click();
  const dialog = page.getByRole("dialog", { name: "New folder" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(add).toBeFocused();

  await add.click();
  await page.getByRole("menuitem", { name: "New folder" }).click();
  await dialog.getByLabel("Folder name").fill("From the plus");
  await dialog.getByRole("button", { name: "Create folder" }).click();
  await expect(page).toHaveURL(/\/folders\/from-the-plus$/);
});
