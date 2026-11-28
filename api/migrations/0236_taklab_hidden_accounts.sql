CREATE TABLE "taklab_hidden_accounts" (
	"key" text PRIMARY KEY NOT NULL,
	"created" timestamp with time zone DEFAULT Now() NOT NULL,
	"username" text NOT NULL
);
