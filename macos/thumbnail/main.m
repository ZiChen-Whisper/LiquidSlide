#import <Foundation/Foundation.h>
#import <QuickLookThumbnailing/QuickLookThumbnailing.h>
#import <ImageIO/ImageIO.h>

static BOOL writeThumbnail(CGImageRef source, NSURL *output) {
    size_t w = CGImageGetWidth(source), h = CGImageGetHeight(source);
    CGFloat scale = MIN(1.0, 2560.0 / MAX(w, h));
    CGImageRef image = CGImageRetain(source);
    if (scale < 1.0) {
        w = MAX(1, lround(w * scale));
        h = MAX(1, lround(h * scale));
        CGColorSpaceRef space = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        CGContextRef ctx = CGBitmapContextCreate(NULL, w, h, 8, 0, space, (CGBitmapInfo)kCGImageAlphaPremultipliedLast);
        CGColorSpaceRelease(space);
        CGImageRelease(image);
        if (!ctx) return NO;
        CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);
        CGContextDrawImage(ctx, CGRectMake(0, 0, w, h), source);
        image = CGBitmapContextCreateImage(ctx);
        CGContextRelease(ctx);
        if (!image) return NO;
    }
    CGImageDestinationRef dest = CGImageDestinationCreateWithURL((__bridge CFURLRef)output, CFSTR("public.png"), 1, NULL);
    BOOL ok = NO;
    if (dest) {
        CGImageDestinationAddImage(dest, image, NULL);
        ok = CGImageDestinationFinalize(dest);
        CFRelease(dest);
    }
    CGImageRelease(image);
    return ok;
}

// Invoke the framework without launching a GUI application or registering a Dock tile.
int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 3) return 2;
        NSURL *input = [NSURL fileURLWithPath:@(argv[1])];
        NSURL *output = [NSURL fileURLWithPath:@(argv[2])];
        QLThumbnailGenerationRequest *request = [[QLThumbnailGenerationRequest alloc]
            initWithFileAtURL:input size:CGSizeMake(2560, 2560) scale:2
            representationTypes:QLThumbnailGenerationRequestRepresentationTypeThumbnail];
        request.iconMode = NO;
        [QLThumbnailGenerator.sharedGenerator generateBestRepresentationForRequest:request
            completionHandler:^(QLThumbnailRepresentation *result, NSError *error) {
                if (!result || result.type != QLThumbnailRepresentationTypeThumbnail) {
                    fprintf(stderr, "%s\n", error.localizedDescription.UTF8String ?: "No slide thumbnail");
                    exit(1);
                }
                exit(writeThumbnail(result.CGImage, output) ? 0 : 1);
            }];
        [NSRunLoop.mainRunLoop run];
    }
    return 1;
}
