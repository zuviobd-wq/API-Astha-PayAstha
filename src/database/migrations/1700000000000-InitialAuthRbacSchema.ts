import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialAuthRbacSchema1700000000000 implements MigrationInterface {
  name = 'InitialAuthRbacSchema1700000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "roles" (
        "id" SERIAL NOT NULL,
        "name" varchar(50) NOT NULL,
        "description" text,
        "is_system_role" boolean NOT NULL DEFAULT true,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_roles_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_roles_name" UNIQUE ("name")
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "permissions" (
        "id" SERIAL NOT NULL,
        "name" varchar(150) NOT NULL,
        "permission_key" varchar(150) NOT NULL,
        "module" varchar(100) NOT NULL,
        "page_name" varchar(100) NOT NULL,
        "action" varchar(30) NOT NULL,
        "description" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_permissions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_permissions_permission_key" UNIQUE ("permission_key")
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_PERMISSIONS_MODULE_ACTION"
      ON "permissions" ("module", "action")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "users" (
        "id" SERIAL NOT NULL,
        "full_name" varchar(150) NOT NULL,
        "email" varchar(255) NOT NULL,
        "phone" varchar(30),
        "password" varchar(255) NOT NULL,
        "profile_image" varchar(500),
        "role_id" integer NOT NULL,
        "status" varchar(30) NOT NULL DEFAULT 'ACTIVE',
        "is_email_verified" boolean NOT NULL DEFAULT false,
        "failed_login_attempts" integer NOT NULL DEFAULT 0,
        "locked_until" timestamptz,
        "last_login_at" timestamptz,
        "last_login_ip" varchar(45),
        "last_login_user_agent" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "created_by" integer,
        "created_ip" varchar(45),
        "created_user_agent" text,
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "updated_by" integer,
        "updated_ip" varchar(45),
        "updated_user_agent" text,
        "deleted_at" timestamptz,
        CONSTRAINT "PK_users_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_users_email" UNIQUE ("email"),
        CONSTRAINT "UQ_users_phone" UNIQUE ("phone"),
        CONSTRAINT "FK_users_role_id" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_users_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_users_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_USERS_ROLE_ID" ON "users" ("role_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_USERS_STATUS" ON "users" ("status")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "role_permissions" (
        "id" SERIAL NOT NULL,
        "role_id" integer NOT NULL,
        "permission_id" integer NOT NULL,
        "granted_by" integer,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_role_permissions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_ROLE_PERMISSIONS_ROLE_PERMISSION" UNIQUE ("role_id", "permission_id"),
        CONSTRAINT "FK_role_permissions_role_id" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_role_permissions_permission_id" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_role_permissions_granted_by" FOREIGN KEY ("granted_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_ROLE_PERMISSIONS_ROLE_ID" ON "role_permissions" ("role_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_ROLE_PERMISSIONS_PERMISSION_ID" ON "role_permissions" ("permission_id")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "user_permissions" (
        "id" SERIAL NOT NULL,
        "user_id" integer NOT NULL,
        "permission_id" integer NOT NULL,
        "granted" boolean NOT NULL DEFAULT true,
        "granted_by" integer,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_user_permissions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_USER_PERMISSIONS_USER_PERMISSION" UNIQUE ("user_id", "permission_id"),
        CONSTRAINT "FK_user_permissions_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_user_permissions_permission_id" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_user_permissions_granted_by" FOREIGN KEY ("granted_by") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_USER_PERMISSIONS_USER_ID" ON "user_permissions" ("user_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_USER_PERMISSIONS_PERMISSION_ID" ON "user_permissions" ("permission_id")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "refresh_sessions" (
        "id" SERIAL NOT NULL,
        "user_id" integer NOT NULL,
        "token_hash" varchar(255) NOT NULL,
        "session_id" uuid NOT NULL,
        "ip_address" varchar(45),
        "user_agent" text,
        "device_info" varchar(255),
        "expires_at" timestamptz NOT NULL,
        "last_used_at" timestamptz,
        "revoked_at" timestamptz,
        "replaced_by_session_id" uuid,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_refresh_sessions_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_refresh_sessions_session_id" UNIQUE ("session_id"),
        CONSTRAINT "FK_refresh_sessions_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_REFRESH_SESSIONS_USER_ID" ON "refresh_sessions" ("user_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_REFRESH_SESSIONS_EXPIRES_AT" ON "refresh_sessions" ("expires_at")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "audit_logs" (
        "id" SERIAL NOT NULL,
        "actor_user_id" integer,
        "target_user_id" integer,
        "action" varchar(100) NOT NULL,
        "module" varchar(100) NOT NULL,
        "description" text NOT NULL,
        "old_values" jsonb,
        "new_values" jsonb,
        "ip_address" varchar(45),
        "user_agent" text,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_audit_logs_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_audit_logs_actor_user_id" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE SET NULL,
        CONSTRAINT "FK_audit_logs_target_user_id" FOREIGN KEY ("target_user_id") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_AUDIT_LOGS_ACTOR_USER_ID" ON "audit_logs" ("actor_user_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_AUDIT_LOGS_TARGET_USER_ID" ON "audit_logs" ("target_user_id")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_AUDIT_LOGS_MODULE_ACTION" ON "audit_logs" ("module", "action")`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_AUDIT_LOGS_CREATED_AT" ON "audit_logs" ("created_at")`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "password_reset_tokens" (
        "id" SERIAL NOT NULL,
        "user_id" integer NOT NULL,
        "token_hash" varchar(255) NOT NULL,
        "expires_at" timestamptz NOT NULL,
        "used_at" timestamptz,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_password_reset_tokens_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_password_reset_tokens_token_hash" UNIQUE ("token_hash"),
        CONSTRAINT "FK_password_reset_tokens_user_id" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_PASSWORD_RESET_TOKENS_USER_ID" ON "password_reset_tokens" ("user_id")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "password_reset_tokens"');
    await queryRunner.query('DROP TABLE IF EXISTS "audit_logs"');
    await queryRunner.query('DROP TABLE IF EXISTS "refresh_sessions"');
    await queryRunner.query('DROP TABLE IF EXISTS "user_permissions"');
    await queryRunner.query('DROP TABLE IF EXISTS "role_permissions"');
    await queryRunner.query('DROP TABLE IF EXISTS "users"');
    await queryRunner.query('DROP TABLE IF EXISTS "permissions"');
    await queryRunner.query('DROP TABLE IF EXISTS "roles"');
  }
}
