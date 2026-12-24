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

typedef void (*ShareCompletion)(void *, const char *);

// The sheet's handler retains this object, never the reverse. Dropping the
// handler (including a failed presentation) must also release the Rust sender.
@interface ForgeShare : NSObject
@property(nonatomic, strong) NSURL *folder;
@property(nonatomic) void *context;
@property(nonatomic) ShareCompletion complete;
- (void)finish:(const char *)error;
@end

@implementation ForgeShare
- (void)finish:(const char *)error {
    void *context;
    @synchronized (self) {
        context = _context;
        _context = NULL;
    }
    if (!context) return;
    [NSFileManager.defaultManager removeItemAtURL:_folder error:NULL];
    _complete(context, error);
}

- (void)dealloc {
    [self finish:"Share sheet closed unexpectedly"];
}
@end

void forge_share(const char *filename, const uint8_t *bytes, size_t length,
                 void *context, ShareCompletion complete) {
    @autoreleasepool {
        NSFileManager *files = NSFileManager.defaultManager;
        NSURL *folder = [files.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
        NSURL *file = [folder URLByAppendingPathComponent:[NSString stringWithUTF8String:filename]];
        ForgeShare *share = [ForgeShare new];
        share.folder = folder;
        share.context = context;
        share.complete = complete;
        NSError *error = nil;
        NSData *data = [NSData dataWithBytesNoCopy:(void *)bytes length:length freeWhenDone:NO];
        if (![files createDirectoryAtURL:folder withIntermediateDirectories:NO attributes:nil error:&error] ||
            ![data writeToURL:file options:NSDataWritingFileProtectionComplete error:&error]) {
            [share finish:error.localizedDescription.UTF8String ?: "Could not write export"];
            return;
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            UIViewController *root = activeRoot();
            if (!root.view.window || root.presentedViewController || root.isBeingDismissed ||
                root.isBeingPresented || root.transitionCoordinator) {
                [share finish:"Close any open sheet and try sharing again"];
                return;
            }
            UIActivityViewController *sheet = [[UIActivityViewController alloc]
                initWithActivityItems:@[file] applicationActivities:nil];
            sheet.popoverPresentationController.sourceView = root.view;
            CGRect bounds = root.view.bounds;
            sheet.popoverPresentationController.sourceRect =
                CGRectMake(CGRectGetMidX(bounds), CGRectGetMidY(bounds), 0, 0);
            sheet.popoverPresentationController.permittedArrowDirections = 0;
            sheet.completionWithItemsHandler = ^(__unused UIActivityType activity, __unused BOOL completed,
                                                 __unused NSArray *items, NSError *failure) {
                [share finish:failure.localizedDescription.UTF8String];
            };
            [root presentViewController:sheet animated:YES completion:nil];
            if (!sheet.presentingViewController) {
                [share finish:"Could not present the share sheet. Try again."];
            }
        });
    }
}
