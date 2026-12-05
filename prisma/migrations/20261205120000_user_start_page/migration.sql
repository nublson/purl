-- What opening the app shows a signed-in user: Home (default) or a new idea.
CREATE TYPE "StartPage" AS ENUM ('HOME', 'NEW_IDEA');

ALTER TABLE "users" ADD COLUMN "startPage" "StartPage" NOT NULL DEFAULT 'HOME';
