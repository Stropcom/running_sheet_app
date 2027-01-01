CREATE TABLE `row_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`sheetId` int NOT NULL,
	`rowId` int NOT NULL,
	`kind` varchar(24) NOT NULL,
	`actorUserId` int,
	`actorCIN` varchar(64),
	`createdAt` bigint NOT NULL,
	`beforeJson` mediumtext,
	`afterJson` mediumtext,
	`note` varchar(500),
	`prevHash` varchar(64),
	`hash` varchar(64) NOT NULL,
	CONSTRAINT `row_history_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `row_attachments` ADD `sha256` varchar(64);--> statement-breakpoint
ALTER TABLE `sheet_rows` ADD `sealedAt` bigint;--> statement-breakpoint
CREATE INDEX `row_history_sheet_idx` ON `row_history` (`sheetId`,`id`);