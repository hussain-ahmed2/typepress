CREATE TYPE "public"."AuthTokenType" AS ENUM('PASSWORD_RESET', 'EMAIL_VERIFICATION');--> statement-breakpoint
CREATE TYPE "public"."CommentStatus" AS ENUM('PENDING', 'APPROVED', 'SPAM', 'TRASH');--> statement-breakpoint
CREATE TYPE "public"."ContentStatus" AS ENUM('DRAFT', 'PUBLISHED', 'ARCHIVED', 'TRASH');--> statement-breakpoint
CREATE TYPE "public"."UserRole" AS ENUM('ADMIN', 'EDITOR', 'AUTHOR', 'VIEWER');--> statement-breakpoint
CREATE TABLE "AuthToken" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"type" "AuthTokenType" NOT NULL,
	"expires_at" timestamp NOT NULL,
	"used_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "AuthToken_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "Comment" (
	"id" text PRIMARY KEY NOT NULL,
	"content_id" text NOT NULL,
	"user_id" text,
	"author_name" text,
	"author_email" text,
	"body" text NOT NULL,
	"status" "CommentStatus" DEFAULT 'PENDING' NOT NULL,
	"parent_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Content" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"status" "ContentStatus" DEFAULT 'DRAFT' NOT NULL,
	"meta" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"author_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	"published_at" timestamp,
	"password" text,
	"is_sticky" boolean DEFAULT false NOT NULL,
	"format" text DEFAULT 'standard' NOT NULL,
	CONSTRAINT "Content_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "Media" (
	"id" text PRIMARY KEY NOT NULL,
	"filename" text NOT NULL,
	"mimetype" text NOT NULL,
	"size" integer NOT NULL,
	"url" text NOT NULL,
	"storage_key" text,
	"width" integer,
	"height" integer,
	"variants" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"uploader_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "MenuItem" (
	"id" text PRIMARY KEY NOT NULL,
	"menu_id" text NOT NULL,
	"label" text NOT NULL,
	"url" text NOT NULL,
	"target" text,
	"parent_id" text,
	"order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Menu" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"location" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "Menu_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "PluginState" (
	"name" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Revision" (
	"id" text PRIMARY KEY NOT NULL,
	"content_id" text NOT NULL,
	"data" jsonb NOT NULL,
	"author_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Session" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Setting" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Taxonomy" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"type" text NOT NULL,
	"parent_id" text,
	CONSTRAINT "Taxonomy_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "TaxonomyRelation" (
	"content_id" text NOT NULL,
	"taxonomy_id" text NOT NULL,
	CONSTRAINT "TaxonomyRelation_content_id_taxonomy_id_pk" PRIMARY KEY("content_id","taxonomy_id")
);
--> statement-breakpoint
CREATE TABLE "User" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"password_hash" text NOT NULL,
	"role" "UserRole" DEFAULT 'AUTHOR' NOT NULL,
	"capabilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"email_verified_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "User_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "AuthToken" ADD CONSTRAINT "AuthToken_user_id_User_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_content_id_Content_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."Content"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_user_id_User_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Content" ADD CONSTRAINT "Content_author_id_User_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."User"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Media" ADD CONSTRAINT "Media_uploader_id_User_id_fk" FOREIGN KEY ("uploader_id") REFERENCES "public"."User"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_menu_id_Menu_id_fk" FOREIGN KEY ("menu_id") REFERENCES "public"."Menu"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Revision" ADD CONSTRAINT "Revision_content_id_Content_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."Content"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Revision" ADD CONSTRAINT "Revision_author_id_User_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."User"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Session" ADD CONSTRAINT "Session_user_id_User_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaxonomyRelation" ADD CONSTRAINT "TaxonomyRelation_content_id_Content_id_fk" FOREIGN KEY ("content_id") REFERENCES "public"."Content"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TaxonomyRelation" ADD CONSTRAINT "TaxonomyRelation_taxonomy_id_Taxonomy_id_fk" FOREIGN KEY ("taxonomy_id") REFERENCES "public"."Taxonomy"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "AuthToken_user_id_type_idx" ON "AuthToken" USING btree ("user_id","type");--> statement-breakpoint
CREATE INDEX "AuthToken_expires_at_idx" ON "AuthToken" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "Comment_content_id_idx" ON "Comment" USING btree ("content_id");--> statement-breakpoint
CREATE INDEX "Comment_user_id_idx" ON "Comment" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "Comment_parent_id_idx" ON "Comment" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "Comment_status_idx" ON "Comment" USING btree ("status");--> statement-breakpoint
CREATE INDEX "Content_type_status_idx" ON "Content" USING btree ("type","status");--> statement-breakpoint
CREATE INDEX "Content_author_id_idx" ON "Content" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "Content_published_at_idx" ON "Content" USING btree ("published_at");--> statement-breakpoint
CREATE INDEX "Content_is_sticky_idx" ON "Content" USING btree ("is_sticky");--> statement-breakpoint
CREATE INDEX "MenuItem_menu_id_idx" ON "MenuItem" USING btree ("menu_id");--> statement-breakpoint
CREATE INDEX "Revision_content_id_idx" ON "Revision" USING btree ("content_id");--> statement-breakpoint
CREATE INDEX "Session_user_id_idx" ON "Session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "Taxonomy_type_idx" ON "Taxonomy" USING btree ("type");