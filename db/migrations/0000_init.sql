CREATE TABLE `categories` (
	`id` varchar(36) NOT NULL,
	`name` varchar(80) NOT NULL,
	`color` varchar(7) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime NOT NULL,
	CONSTRAINT `categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `categories_name_uq` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `links` (
	`id` varchar(36) NOT NULL,
	`from_task_id` varchar(36) NOT NULL,
	`to_task_id` varchar(36) NOT NULL,
	`type` enum('blocks','related') NOT NULL,
	`created_at` datetime NOT NULL,
	CONSTRAINT `links_id` PRIMARY KEY(`id`),
	CONSTRAINT `links_pair_uq` UNIQUE(`from_task_id`,`to_task_id`)
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` varchar(36) NOT NULL,
	`name` varchar(60) NOT NULL,
	CONSTRAINT `tags_id` PRIMARY KEY(`id`),
	CONSTRAINT `tags_name_uq` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `task_tags` (
	`task_id` varchar(36) NOT NULL,
	`tag_id` varchar(36) NOT NULL,
	CONSTRAINT `task_tags_task_id_tag_id_pk` PRIMARY KEY(`task_id`,`tag_id`)
);
--> statement-breakpoint
CREATE TABLE `tasks` (
	`id` varchar(36) NOT NULL,
	`parent_id` varchar(36),
	`title` varchar(300) NOT NULL,
	`description` text NOT NULL,
	`due_date` date,
	`priority` int NOT NULL DEFAULT 30,
	`duration_minutes` int,
	`duration_unit` enum('min','h','d') NOT NULL DEFAULT 'h',
	`duration_override` boolean NOT NULL DEFAULT false,
	`category_id` varchar(36),
	`done_at` datetime,
	`archived_at` datetime,
	`pos_x` double,
	`pos_y` double,
	`pinned` boolean NOT NULL DEFAULT false,
	`created_at` datetime NOT NULL,
	`updated_at` datetime NOT NULL,
	CONSTRAINT `tasks_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `links` ADD CONSTRAINT `links_from_task_id_tasks_id_fk` FOREIGN KEY (`from_task_id`) REFERENCES `tasks`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `links` ADD CONSTRAINT `links_to_task_id_tasks_id_fk` FOREIGN KEY (`to_task_id`) REFERENCES `tasks`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `task_tags` ADD CONSTRAINT `task_tags_task_id_tasks_id_fk` FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `task_tags` ADD CONSTRAINT `task_tags_tag_id_tags_id_fk` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_parent_id_tasks_id_fk` FOREIGN KEY (`parent_id`) REFERENCES `tasks`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `tasks` ADD CONSTRAINT `tasks_category_id_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `tasks_parent_idx` ON `tasks` (`parent_id`);