#import <UIKit/UIKit.h>

void forge_impact(int style) {
    dispatch_async(dispatch_get_main_queue(), ^{
        UIImpactFeedbackGenerator *generator = [[UIImpactFeedbackGenerator alloc] initWithStyle:style];
        [generator impactOccurred];
    });
}

static UIViewController *activeRoot(void) {
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if (scene.activationState != UISceneActivationStateForegroundActive ||
            ![scene isKindOfClass:UIWindowScene.class]) continue;
        for (UIWindow *window in ((UIWindowScene *)scene).windows) {
            if (window.isKeyWindow) return window.rootViewController;
        }
    }
    return nil;
}

void forge_share(const char *filename, const uint8_t *bytes, size_t length,
                 void *context, void (*complete)(void *, const char *)) {
    @autoreleasepool {
        NSFileManager *files = NSFileManager.defaultManager;
        NSURL *folder = [files.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
        NSURL *file = [folder URLByAppendingPathComponent:[NSString stringWithUTF8String:filename]];
        NSError *error = nil;
        NSData *data = [NSData dataWithBytesNoCopy:(void *)bytes length:length freeWhenDone:NO];
        if (![files createDirectoryAtURL:folder withIntermediateDirectories:NO attributes:nil error:&error] ||
            ![data writeToURL:file options:NSDataWritingFileProtectionComplete error:&error]) {
            [files removeItemAtURL:folder error:NULL];
            complete(context, error.localizedDescription.UTF8String ?: "Could not write export");
            return;
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            UIViewController *root = activeRoot();
            if (!root.view.window || root.presentedViewController) {
                [files removeItemAtURL:folder error:NULL];
                complete(context, "Close any open sheet and try sharing again");
                return;
            }
            UIActivityViewController *sheet = [[UIActivityViewController alloc]
                initWithActivityItems:@[file] applicationActivities:nil];
            sheet.popoverPresentationController.sourceView = root.view;
            sheet.popoverPresentationController.sourceRect = root.view.bounds;
            sheet.completionWithItemsHandler = ^(__unused UIActivityType activity, __unused BOOL completed,
                                                 __unused NSArray *items, NSError *failure) {
                [files removeItemAtURL:folder error:NULL];
                complete(context, failure.localizedDescription.UTF8String);
            };
            [root presentViewController:sheet animated:YES completion:nil];
        });
    }
}
