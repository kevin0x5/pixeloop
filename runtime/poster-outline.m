#import <Foundation/Foundation.h>
#import <CoreText/CoreText.h>
#import <CoreGraphics/CoreGraphics.h>

// Convert real shaped runs, including the fallback font chosen for each glyph.
// Core Text and SVG use opposite vertical axes.
static NSString *outlinePosterRow(NSDictionary *row, NSMutableOrderedSet *fonts) {
    NSString *name = [row[@"weight"] intValue] >= 600 ? @"Arial-BoldMT" : @"ArialMT";
    if ([row[@"type"] isEqual:@"serif"]) name = @"Georgia-Bold";
    if ([row[@"type"] isEqual:@"mono"]) name = @"Menlo-Bold";
    CTFontRef face = CTFontCreateWithName((__bridge CFStringRef)name, [row[@"size"] doubleValue], NULL);
    NSDictionary *attrs = @{ (__bridge NSString *)kCTFontAttributeName: CFBridgingRelease(face),
                             (__bridge NSString *)kCTKernAttributeName: row[@"spacing"],
                             (__bridge NSString *)kCTLanguageAttributeName: @"zh-CN" };
    NSString *text = row[@"text"];
    NSAttributedString *str = [[NSAttributedString alloc] initWithString:text attributes:attrs];
    CTLineRef line = CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)str);
    NSMutableString *path = [NSMutableString string];
    for (id value in (__bridge NSArray *)CTLineGetGlyphRuns(line)) {
        CTRunRef run = (__bridge CTRunRef)value;
        CTFontRef font = CFDictionaryGetValue(CTRunGetAttributes(run), kCTFontAttributeName);
        NSString *family = CFBridgingRelease(CTFontCopyPostScriptName(font));
        if ([family containsString:@"LastResort"]) { CFRelease(line); return nil; }
        [fonts addObject:family];
        for (CFIndex i=0; i<CTRunGetGlyphCount(run); i++) {
            CGGlyph glyph;
            CGPoint p;
            CFRange range = CFRangeMake(i, 1);
            CTRunGetGlyphs(run, range, &glyph);
            CTRunGetPositions(run, range, &p);
            CGAffineTransform t = CGAffineTransformMake(1,0,0,-1,[row[@"x"] doubleValue]+p.x,[row[@"y"] doubleValue]-p.y);
            CGPathRef shape = glyph ? CTFontCreatePathForGlyph(font, glyph, &t) : NULL;
            if (!shape || CGPathIsEmpty(shape)) {
                if (shape) CGPathRelease(shape);
                CFIndex index;
                CTRunGetStringIndices(run, range, &index);
                if (index>=0 && index<text.length && [NSCharacterSet.whitespaceCharacterSet characterIsMember:[text characterAtIndex:index]]) continue;
                CFRelease(line);
                return nil;
            }
            CGPathApplyWithBlock(shape, ^(const CGPathElement *e) {
                const int counts[] = {1,1,2,3,0};
                [path appendFormat:@"%c", "MLQCZ"[e->type]];
                for (int j=0; j<counts[e->type]; j++)
                    [path appendFormat:@"%.2f %.2f ", e->points[j].x, e->points[j].y];
            });
            CGPathRelease(shape);
        }
    }
    CFRelease(line);
    return path;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc != 2) return 1;
        NSData *input = [NSData dataWithContentsOfFile:[NSString stringWithUTF8String:argv[1]]];
        NSArray *rows = [NSJSONSerialization JSONObjectWithData:input options:0 error:NULL];
        NSMutableArray *paths = [NSMutableArray array];
        NSMutableOrderedSet *fonts = [NSMutableOrderedSet orderedSet];
        for (NSDictionary *row in rows) {
            NSString *path = outlinePosterRow(row, fonts);
            if (!path.length) return 2;
            [paths addObject:path];
        }
        NSData *json = [NSJSONSerialization dataWithJSONObject:@{@"paths":paths, @"fonts":fonts.array} options:0 error:NULL];
        [[NSFileHandle fileHandleWithStandardOutput] writeData:json];
    }
}
