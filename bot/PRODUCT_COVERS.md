# Avto A1 product covers

The add-product sheet uses a 1080×1080 local JPEG by default. It needs the existing ImgBB upload integration only. It lays out the entered product name with the first picture. Dense rectangular packs on neutral surfaces may be cropped. Check labels before saving. “Asl rasm” bypasses the cover. Cloning preserves the existing pictures by default.

A generated cover becomes img and images[0]. With fewer than three inputs the original follows it. With three, images[1:3] stay unchanged. originalImage retains the first photo URL in both cases. No existing catalog entry is migrated.

## Optional paid editing

Deploy the matching bot before enabling studio in the mini app. The admin task uses the existing ai_admin_tasks permissions. Configure A1_IMAGE_API_KEY for OpenAI image edits and A1_IMGBB_KEY for ImgBB as server secrets only. Set a provider spending limit before enabling. No secrets belong in this repo. Without both, the bot responds not_configured. Restart the bot after provisioning.

The first studio selection asks for confirmation. With studio selected, an uploaded main image URL and the product name go to the image provider, then the output goes to ImgBB. A change to the title or main picture can initiate another request. Switching modes does not refund in-flight edits. The process permits ten attempts per rolling hour per running bot instance. Restarts reset this guard. The limit is not a billing cap. Uploaded but discarded files can remain on ImgBB.

For staging, use one admin test product, check the exact packaging text, part number, quantity, title and thumbnail before saving. Confirm the new product gallery, then test cancellation, a provider failure, and the next form. Choose Asl rasm to bypass generation. Removing the two keys and restarting disables paid edits.
