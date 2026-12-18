CREATE TABLE `active_operations_lane` (
	`user_id` text NOT NULL,
	`lane` text NOT NULL,
	`owner` text NOT NULL,
	`kind` text NOT NULL,
	`expires_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `lane`),
	FOREIGN KEY (`user_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
INSERT INTO `active_operations_lane` (`user_id`, `lane`, `owner`, `kind`, `expires_at`)
SELECT `user_id`, 'feed', `owner`, `kind`, `expires_at` FROM `active_operations`;
--> statement-breakpoint
DROP TABLE `active_operations`;
--> statement-breakpoint
ALTER TABLE `active_operations_lane` RENAME TO `active_operations`;
